import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import type { ScenePatch, SceneRecord } from '@/lib/scene';

import {
  TRANSFORM_CANVAS,
  TRANSFORM_CLICK_POINTS,
  TRANSFORM_GRID,
  TRANSFORM_GROUP_MATRIX,
  TRANSFORM_IDS,
  TRANSFORM_LOCATION_NAME,
  TRANSFORM_RESULT_NAME,
  TRANSFORM_SCENE_NAME,
  TRANSFORM_TOKEN_IDS,
  transformResultPatch,
  transformShowcasePatch,
} from '../support/scene-transform';
import {
  openLocationOverview,
  openScratchScenesTab,
  seedScratchParty,
} from './editor-helpers';
import { openApp, prepare } from './helpers';
import { expectDisplayLive } from './layout-helpers';

/**
 * ─── LANDMARK: TRANSFORM VISUAL HELPERS ───────────────────────────────────
 * Сев локации «Transform hall» (showcase + result, 24×16 в холсте 48×32),
 * открытие редактора/просмотрщика/ТВ, выбор полной группы и одиночной
 * фигуры кликом в мировую точку, числовые поля «Трансформации», жесты
 * rotate/resize и проверки мира/сохранения.
 *
 * Координаты клика считаются из геометрии канваса (вписывание
 * `preserveAspectRatio: meet`, padding и transform камеры), а не из долей
 * DOM-bbox: у повёрнутой фигуры центр bbox в экране не обязан попадать в
 * заливку. Кадры не зависят от демо-стола: фикстура PATCH-ится в отдельном
 * временном столе.
 */

/** `SCENE_CELL_PX` и `CANVAS_PADDING` из рендера канваса (см. комментарий). */
const CELL_PX = 40;
const CANVAS_PADDING = 14;

/**
 * Активный канвас кадра: в просмотрщике поверх композитной карты локации в
 * DOM два `scene-canvas`, поэтому берём канвас `scene-viewer`, когда он открыт;
 * в редакторе/ТВ/на экране — единственный канвас страницы.
 */
async function activeCanvas(page: Page): Promise<Locator> {
  const viewer = page.getByTestId('scene-viewer');
  if ((await viewer.count()) > 0 && (await viewer.isVisible())) {
    const scoped = viewer.getByTestId('scene-canvas');
    if ((await scoped.count()) > 0) return scoped.first();
  }
  return page.getByTestId('scene-canvas').first();
}

export interface TransformScratch {
  partyId: string;
  locationId: string;
  showcaseId: string;
  resultId: string;
}

type TransformInput = 'angle' | 'scaleX' | 'scaleY' | 'skewX';

const FIELD_TEST_IDS: Record<TransformInput, string> = {
  angle: 'scene-transform-angle',
  scaleX: 'scene-transform-scale-x',
  scaleY: 'scene-transform-scale-y',
  skewX: 'scene-transform-skew-x',
};

type TransformValues = Partial<Record<TransformInput, number | string>>;

function sceneUrl(partyId: string, sceneId: string): string {
  return `/api/parties/${partyId}/scenes/${sceneId}`;
}

async function patchScene(
  page: Page,
  partyId: string,
  sceneId: string,
  patch: ScenePatch,
  label: string,
): Promise<void> {
  const response = await page.request.patch(sceneUrl(partyId, sceneId), {
    headers: { 'If-Match': '*' },
    data: patch,
  });
  expect(response.status(), `PATCH сцены «${label}»`).toBe(200);
}

export async function activateTransformScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<void> {
  const response = await page.request.put(
    `/api/parties/${partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(response.status(), 'активная сцена').toBe(200);
}

/**
 * Свой временный стол с локацией «Transform hall»: сцены showcase и result
 * PATCH-ятся сразу после создания, порталы связывают их в обе стороны.
 */
export async function seedTransformScenes(
  page: Page,
  context: BrowserContext,
): Promise<TransformScratch> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Transform hall scratch',
    chapters: ['Chapter One'],
    locations: [
      {
        chapter: 0,
        name: TRANSFORM_LOCATION_NAME,
        cols: TRANSFORM_CANVAS.cols,
        rows: TRANSFORM_CANVAS.rows,
        grid: { unit: 'ft', size: 5 },
        background: 'stone-dark',
        scenes: [
          {
            name: TRANSFORM_SCENE_NAME,
            grid: { cols: 24, rows: 16 },
            x: 0,
            y: 0,
          },
          {
            name: TRANSFORM_RESULT_NAME,
            grid: { cols: 24, rows: 16 },
            x: 24,
            y: 0,
          },
        ],
      },
    ],
  });
  const locationId = scratch.locationIds[0];
  const showcaseId = scratch.sceneIds[TRANSFORM_SCENE_NAME];
  const resultId = scratch.sceneIds[TRANSFORM_RESULT_NAME];
  expect(locationId, 'локация трансформаций создана').toBeTruthy();
  expect(showcaseId, 'сцена showcase создана').toBeTruthy();
  expect(resultId, 'сцена result создана').toBeTruthy();

  await patchScene(
    page,
    scratch.partyId,
    showcaseId,
    transformShowcasePatch(resultId),
    TRANSFORM_SCENE_NAME,
  );
  await patchScene(
    page,
    scratch.partyId,
    resultId,
    transformResultPatch(showcaseId),
    TRANSFORM_RESULT_NAME,
  );
  await activateTransformScene(page, scratch.partyId, showcaseId);
  return {
    partyId: scratch.partyId,
    locationId,
    showcaseId,
    resultId,
  };
}

export async function readTransformScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(sceneUrl(partyId, sceneId));
  expect(response.ok(), 'чтение сцены').toBe(true);
  return ((await response.json()) as { scene: SceneRecord }).scene;
}

export async function openTransformOverview(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await openLocationOverview(page, TRANSFORM_LOCATION_NAME);
}

/**
 * Открыть редактор сцены локации: обзор → карандаш в строке сцены.
 * Возвращает к обзору после закрытия редактора.
 */
export async function openTransformEditor(
  page: Page,
  partyId: string,
  sceneName: string = TRANSFORM_SCENE_NAME,
): Promise<void> {
  await openTransformOverview(page, partyId);
  const row = page
    .getByTestId('location-scene-row')
    .filter({ hasText: sceneName })
    .first();
  await expect(row, `строка сцены «${sceneName}»`).toBeVisible();
  await row.getByTestId('location-scene-edit').click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(await activeCanvas(page)).toBeVisible();
}

/**
 * Открыть read-only просмотрщик сцены локации: карточка локации → просмотр
 * локации → плитка сцены → SceneViewer поверх.
 */
export async function openTransformViewer(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<void> {
  // Сцена лежит в локации: глубокий deep link открывает обзор локации и
  // SceneViewer поверх него (тот же путь, что F5/ссылка из истории), без
  // клика по плитке — композитная карта плиток больше не имеет.
  const listResponse = await page.request.get(`/api/parties/${partyId}/scenes`);
  expect(listResponse.status(), 'список сцен и локаций').toBe(200);
  const list = (await listResponse.json()) as {
    locations: Array<{ id: string }>;
  };
  const locationId = list.locations[0]?.id;
  expect(locationId, 'локация сцены существует').toBeTruthy();
  await openApp(
    page,
    `/tables/${partyId}?tab=scenes&legacy=1&location=${locationId}&locationView=1&sceneView=${sceneId}`,
  );
  await expect(page.getByTestId('location-viewer')).toBeVisible();
  await expect(page.getByTestId('scene-viewer')).toBeVisible();
  await expect(await activeCanvas(page)).toBeVisible();
}

/** Закрыть редактор кнопкой «Готово» и дождаться обзора локации. */
export async function closeTransformEditor(page: Page): Promise<void> {
  await page.getByTestId('scene-editor-done').click();
  await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
  await expect(page.getByTestId('location-overview')).toBeVisible();
}

/**
 * Экран стола для трансформированной сцены: выпустить ссылку, сделать сцену
 * активной, уйти гостем и открыть `/display/<token>`. `tv` включает
 * 1920×1080, иначе остаётся вьюпорт проекта (телефон).
 */
export async function openTransformDisplay(
  page: Page,
  context: BrowserContext,
  partyId: string,
  sceneId: string,
  options: { tv?: boolean } = {},
): Promise<void> {
  if (options.tv) {
    await page.setViewportSize({ width: 1920, height: 1080 });
  }
  await activateTransformScene(page, partyId, sceneId);
  const issued = await page.request.post(`/api/parties/${partyId}/display`, {
    data: {},
  });
  expect(issued.ok(), 'выпуск ссылки экрана').toBe(true);
  const { token } = (await issued.json()) as { token: string };
  expect(token, 'токен экрана').toBeTruthy();
  // Гость: убираем и cookie сессии, и localStorage-снимок пользователя —
  // иначе клиентский bootstrap видит «вошедшего» без сессии и уводит на
  // /login?next=… вместо публичного экрана.
  await context.clearCookies();
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      /* до первой навигации storage может быть недоступен */
    }
  });
  await prepare(context, {
    authenticated: false,
    language: 'en',
    theme: 'dark',
  });
  await openApp(page, `/display/${token}`);
  await expect(page.getByTestId('display-screen')).toBeVisible();
  await expectDisplayLive(page);
}

/** Точка мира (клетки) → координаты окна с учётом вписывания и камеры. */
export async function worldToClient(
  page: Page,
  point: { x: number; y: number },
): Promise<{ x: number; y: number }> {
  const canvas = await activeCanvas(page);
  const box = await canvas.boundingBox();
  expect(box, 'канвас сцены виден').not.toBeNull();
  const pan = (await canvas.getAttribute('data-pan')) ?? '0,0';
  const zoom = Number((await canvas.getAttribute('data-zoom')) ?? '1');
  const [panX, panY] = pan.split(',').map(Number);
  const width = TRANSFORM_GRID.cols * CELL_PX;
  const height = TRANSFORM_GRID.rows * CELL_PX;
  const innerWidth = box!.width - CANVAS_PADDING * 2;
  const innerHeight = box!.height - CANVAS_PADDING * 2;
  const fit = Math.min(innerWidth / width, innerHeight / height);
  const offsetX = CANVAS_PADDING + (innerWidth - width * fit) / 2;
  const offsetY = CANVAS_PADDING + (innerHeight - height * fit) / 2;
  const cx = box!.width / 2;
  const cy = box!.height / 2;
  const localX = offsetX + point.x * CELL_PX * fit;
  const localY = offsetY + point.y * CELL_PX * fit;
  return {
    x: box!.x + cx + (localX - cx) * zoom + panX,
    y: box!.y + cy + (localY - cy) * zoom + panY,
  };
}

export async function clickWorldPoint(
  page: Page,
  point: { x: number; y: number },
): Promise<void> {
  const client = await worldToClient(page, point);
  await page.mouse.click(client.x, client.y);
}

/** Клик по участнику группы (обычный клик выбирает полную группу). */
export async function selectTransformGroup(page: Page): Promise<void> {
  await clickWorldPoint(page, TRANSFORM_CLICK_POINTS.groupRect);
  await expect(page.getByTestId('scene-transform-overlay')).toHaveAttribute(
    'data-frame-kind',
    'group',
  );
}

/** Ctrl/Cmd-клик или клик по одиночной фигуре вне группы. */
export async function selectTransformSingle(
  page: Page,
  point: { x: number; y: number },
): Promise<void> {
  await clickWorldPoint(page, point);
  await expect(page.getByTestId('scene-transform-overlay')).toHaveAttribute(
    'data-frame-kind',
    'single',
  );
}

/** Рамка, 4 угловые ручки и ручка поворота — ровно по одной на цель. */
export async function expectTransformHandles(
  page: Page,
  kind: 'single' | 'group',
): Promise<void> {
  const overlay = page.getByTestId('scene-transform-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('data-frame-kind', kind);
  await expect(page.getByTestId('scene-transform-frame')).toHaveCount(1);
  await expect(page.getByTestId('scene-resize-handle')).toHaveCount(4);
  for (const corner of ['nw', 'ne', 'se', 'sw']) {
    await expect(
      overlay.locator(
        `[data-testid="scene-resize-handle"][data-corner="${corner}"]`,
      ),
    ).toHaveCount(1);
  }
  const rotate = page.getByTestId('scene-rotate-handle');
  await expect(rotate).toHaveCount(1);
  await expect(rotate).toHaveAttribute('role', 'img');
  await expect(rotate).toHaveAttribute('aria-label', 'Rotate handle');
  await expect(page.getByTestId('scene-rotate-stem')).toHaveCount(1);
}

/** Углы рамки в координатах viewBox (пиксели: клетка × 40). */
export async function transformFramePoints(
  page: Page,
): Promise<Array<{ x: number; y: number }>> {
  const raw = await page
    .getByTestId('scene-transform-frame')
    .getAttribute('points');
  expect(raw, 'рамка трансформации нарисована').toBeTruthy();
  return raw!
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { x, y };
    });
}

/**
 * Геометрия рамки: у группы (и у identity-фигуры без матрицы) стороны
 * параллельны осям; у трансформированной одиночной фигуры — ориентированная
 * (образ локального bbox).
 */
export async function expectFrameGeometry(
  page: Page,
  kind: 'axis-aligned' | 'oriented',
): Promise<void> {
  const points = await transformFramePoints(page);
  expect(points).toHaveLength(4);
  const [nw, ne, se, sw] = points;
  const nearlyEqual = (left: number, right: number) =>
    Math.abs(left - right) < 0.05;
  if (kind === 'axis-aligned') {
    expect(
      nearlyEqual(nw.y, ne.y),
      'рамка: верхняя сторона горизонтальна',
    ).toBe(true);
    expect(nearlyEqual(ne.x, se.x), 'рамка: правая сторона вертикальна').toBe(
      true,
    );
    expect(nearlyEqual(se.y, sw.y), 'рамка: нижняя сторона горизонтальна').toBe(
      true,
    );
    expect(nearlyEqual(sw.x, nw.x), 'рамка: левая сторона вертикальна').toBe(
      true,
    );
    return;
  }
  // Ориентированная рамка повёрнута: ни одна сторона не параллельна осям.
  const edge = { dx: ne.x - nw.x, dy: ne.y - nw.y };
  expect(
    Math.abs(edge.dx),
    'одиночная: сторона не вертикальна',
  ).toBeGreaterThan(2);
  expect(
    Math.abs(edge.dy),
    'одиночная: сторона не горизонтальна',
  ).toBeGreaterThan(2);
}

/** Углы рамки в мировых клетках совпадают с ожидаемым AABB (допуск 0.02). */
export async function expectFrameWorldBounds(
  page: Page,
  expected: {
    nw: { x: number; y: number };
    ne: { x: number; y: number };
    se: { x: number; y: number };
    sw: { x: number; y: number };
  },
): Promise<void> {
  const points = await transformFrameWorldPoints(page);
  expect(points).toHaveLength(4);
  const corners = ['nw', 'ne', 'se', 'sw'] as const;
  for (let index = 0; index < corners.length; index += 1) {
    const corner = corners[index];
    expect(
      Math.abs(points[index].x - expected[corner].x),
      `рамка ${corner}.x`,
    ).toBeLessThanOrEqual(0.02);
    expect(
      Math.abs(points[index].y - expected[corner].y),
      `рамка ${corner}.y`,
    ).toBeLessThanOrEqual(0.02);
  }
}

export async function expectTransformFields(
  page: Page,
  expected: TransformValues,
): Promise<void> {
  for (const [field, value] of Object.entries(expected) as Array<
    [TransformInput, number | string]
  >) {
    await expect(
      page.getByTestId(FIELD_TEST_IDS[field]),
      `поле «${field}»`,
    ).toHaveValue(String(value));
  }
}

/** Текущие значения полей «Трансформации» (числа из input). */
export async function readTransformFields(
  page: Page,
): Promise<Record<TransformInput, number>> {
  const values = {} as Record<TransformInput, number>;
  for (const [field, testId] of Object.entries(FIELD_TEST_IDS) as Array<
    [TransformInput, string]
  >) {
    values[field] = Number(await page.getByTestId(testId).inputValue());
  }
  return values;
}

export async function fillTransformFields(
  page: Page,
  values: TransformValues,
): Promise<void> {
  for (const [field, value] of Object.entries(values) as Array<
    [TransformInput, number | string]
  >) {
    await page.getByTestId(FIELD_TEST_IDS[field]).fill(String(value));
  }
}

export async function applyTransform(
  page: Page,
  values: TransformValues,
): Promise<void> {
  await fillTransformFields(page, values);
  await page.getByTestId('scene-transform-apply').click();
}

/** Ручка «Сбросить» есть только у одиночной фигуры с матрицей. */
export async function expectResetControl(
  page: Page,
  availability: 'single' | 'absent' | 'disabled',
): Promise<void> {
  const reset = page.getByTestId('scene-transform-reset');
  if (availability === 'absent') {
    await expect(reset).toHaveCount(0);
    return;
  }
  await expect(reset).toHaveCount(1);
  if (availability === 'disabled') {
    await expect(reset).toBeDisabled();
  } else {
    await expect(reset).toBeEnabled();
  }
}

/**
 * Планшет: свойства — выезжающая панель 340 px поверх канваса. Открыть её
 * кнопкой в шапке и дождаться, пока поля «Трансформации» окажутся в кадре.
 */
export async function openTransformPanel(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  if (!(await panel.isVisible())) {
    await page.getByTestId('scene-editor-properties-toggle').click();
  }
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('scene-transform-panel')).toBeVisible();
}

export async function closeTransformPanel(page: Page): Promise<void> {
  await page.getByTestId('scene-editor-properties-toggle').click();
  await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
}

/**
 * Панель «Трансформация» на планшете не переполняется: ширина 340 px,
 * прижата к правому краю, поля и кнопки целиком внутри панели, тач-цели
 * кнопок не меньше 32 px.
 */
export async function expectTransformPanelFits(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  const box = await panel.boundingBox();
  expect(box, 'панель свойств видна').not.toBeNull();
  expect(box!.width, 'ширина панели 340 px').toBeCloseTo(340, 0);
  expect(
    Math.abs(box!.x + box!.width - page.viewportSize()!.width),
    'панель прижата к правому краю',
  ).toBeLessThanOrEqual(1);
  for (const field of Object.values(FIELD_TEST_IDS)) {
    const locator = page.getByTestId(field);
    await expect(locator, `поле ${field}`).toBeVisible();
    const fieldBox = await locator.boundingBox();
    expect(fieldBox, `bbox поля ${field}`).not.toBeNull();
    expect(
      fieldBox!.x,
      `поле ${field} не вылезает влево`,
    ).toBeGreaterThanOrEqual(box!.x);
    expect(
      fieldBox!.x + fieldBox!.width,
      `поле ${field} не вылезает вправо`,
    ).toBeLessThanOrEqual(box!.x + box!.width + 1);
  }
  for (const testId of ['scene-transform-apply']) {
    const control = page.getByTestId(testId);
    await expect(control, `кнопка ${testId}`).toBeVisible();
    const controlBox = await control.boundingBox();
    expect(controlBox, `bbox кнопки ${testId}`).not.toBeNull();
    expect(
      controlBox!.height,
      `высота кнопки ${testId}`,
    ).toBeGreaterThanOrEqual(32);
    expect(
      controlBox!.x + controlBox!.width,
      `кнопка ${testId} не вылезает вправо`,
    ).toBeLessThanOrEqual(box!.x + box!.width + 1);
  }
}

export async function saveTransformScene(page: Page): Promise<void> {
  await page
    .getByTestId('scene-editor-overlay')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.getByTestId('scene-save-state')).toHaveText('Saved', {
    timeout: 10_000,
  });
}

function findPrimitive(scene: SceneRecord, id: string) {
  const primitive = scene.primitives.find((item) => item.id === id);
  expect(primitive, `примитив ${id} в сцене`).toBeDefined();
  return primitive!;
}

export function primitiveMatrix(
  scene: SceneRecord,
  id: string,
): number[] | undefined {
  return findPrimitive(scene, id).matrix;
}

export function expectSceneMatrix(
  scene: SceneRecord,
  id: string,
  expected: readonly number[],
): void {
  const actual = primitiveMatrix(scene, id);
  expect(actual, `матрица ${id} записана`).toBeDefined();
  expect(actual, `матрица ${id}: длина`).toHaveLength(6);
  for (let index = 0; index < 6; index += 1) {
    expect(
      Math.abs(actual![index] - expected[index]),
      `матрица ${id}[${index}]`,
    ).toBeLessThanOrEqual(1e-5);
  }
}

/** Декомпозиция линейной части `R(θ)·S(sx,sy)·K(α)` для проверок жестов. */
export function decomposeMatrix(matrix: readonly number[]): {
  angle: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
} {
  const [a, b, c, d] = matrix;
  const scaleX = Math.hypot(a, b);
  const det = a * d - b * c;
  const scaleY = det / scaleX;
  return {
    angle: (Math.atan2(b, a) * 180) / Math.PI,
    scaleX,
    scaleY,
    skewX: (Math.atan2(a * c + b * d, det) * 180) / Math.PI,
  };
}

/** Токены/HP, инициатива и портал не трансформируются вместе с фигурами. */
export function expectNonTransformablesUnchanged(
  before: SceneRecord,
  after: SceneRecord,
): void {
  expect(after.tokens, 'токены и HP не трансформируются').toEqual(
    before.tokens,
  );
  expect(after.initiative, 'инициатива не трансформируется').toEqual(
    before.initiative,
  );
  expect(after.portals, 'портал не трансформируется').toEqual(before.portals);
  expect(after.grid, 'сетка не меняется').toEqual(before.grid);
}

export async function portalMarkerBox(page: Page): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  const marker = page
    .getByTestId('scene-portal-marker')
    .filter({ hasText: 'To the result' })
    .first();
  await expect(marker).toBeVisible();
  const box = await marker.boundingBox();
  expect(box, 'маркер портала на канвасе').not.toBeNull();
  return box!;
}

/**
 * Перетащить ручку поворота на `degrees` вокруг центра рамки (мышью).
 * `shift` включает снап 15°. Центр рамки — центр её bbox: образ локального
 * центра при аффинном отображении остаётся центром мирового AABB.
 */
export async function dragRotateHandle(
  page: Page,
  degrees: number,
  options: { shift?: boolean } = {},
): Promise<void> {
  const frame = await page.getByTestId('scene-transform-frame').boundingBox();
  const circle = await page
    .getByTestId('scene-rotate-handle')
    .locator('circle')
    .first()
    .boundingBox();
  expect(frame, 'рамка для жеста поворота').not.toBeNull();
  expect(circle, 'ручка поворота видна').not.toBeNull();
  const center = {
    x: frame!.x + frame!.width / 2,
    y: frame!.y + frame!.height / 2,
  };
  const start = {
    x: circle!.x + circle!.width / 2,
    y: circle!.y + circle!.height / 2,
  };
  const radians = (degrees * Math.PI) / 180;
  const dx = start.x - center.x;
  const dy = start.y - center.y;
  const target = {
    x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians),
  };
  await page.mouse.move(start.x, start.y);
  if (options.shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 12 });
  await page.mouse.up();
  if (options.shift) await page.keyboard.up('Shift');
}

/** Пикселей на клетку в экране при текущей камере канваса. */
async function cellScreenPx(page: Page): Promise<number> {
  const canvas = await activeCanvas(page);
  const box = await canvas.boundingBox();
  expect(box, 'канвас сцены виден').not.toBeNull();
  const zoom = Number((await canvas.getAttribute('data-zoom')) ?? '1');
  const width = TRANSFORM_GRID.cols * CELL_PX;
  const height = TRANSFORM_GRID.rows * CELL_PX;
  const fit = Math.min(
    (box!.width - CANVAS_PADDING * 2) / width,
    (box!.height - CANVAS_PADDING * 2) / height,
  );
  return CELL_PX * fit * zoom;
}

/**
 * Потянуть угловую ручку `corner` на мировую дельту в клетках. Старт — центр
 * ручки в экране, поэтому жест не зависит от того, попала ли точка ровно в
 * угол; смещение переводится в пиксели текущим масштабом канваса.
 */
export async function dragResizeHandle(
  page: Page,
  corner: 'nw' | 'ne' | 'se' | 'sw',
  delta: { x: number; y: number },
  options: { shift?: boolean } = {},
): Promise<void> {
  const handle = page.locator(
    `[data-testid="scene-resize-handle"][data-corner="${corner}"]`,
  );
  const box = await handle.boundingBox();
  expect(box, `ручка ${corner} видна`).not.toBeNull();
  const scale = await cellScreenPx(page);
  const start = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
  const target = {
    x: start.x + delta.x * scale,
    y: start.y + delta.y * scale,
  };
  await page.mouse.move(start.x, start.y);
  if (options.shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 12 });
  await page.mouse.up();
  if (options.shift) await page.keyboard.up('Shift');
}

/** Углы рамки в мировых клетках — по точкам viewBox (делим на 40). */
export async function transformFrameWorldPoints(
  page: Page,
): Promise<Array<{ x: number; y: number }>> {
  return (await transformFramePoints(page)).map((point) => ({
    x: point.x / CELL_PX,
    y: point.y / CELL_PX,
  }));
}

/**
 * Трансформированный showcase отрисован миром: фигуры с матрицей — `<path>`
 * по мировым контурам (дуги остаются `A`, кубики `C`, замкнутые `Z`),
 * identity-контроль — прежний `<rect>` без матрицы, метка с матрицей несёт
 * `rotate/scale`, токены и маркер скрытого на месте, портал нарисован.
 */
export async function expectTransformCanvas(
  page: Page,
  options: {
    readOnly?: boolean;
    /** Матрица группы: showcase (поворот 12°) или result (25.937°). */
    groupMatrix?: readonly number[];
  } = {},
): Promise<void> {
  const groupMatrix = options.groupMatrix ?? TRANSFORM_GROUP_MATRIX;
  const canvas = await activeCanvas(page);
  await expect(canvas).toHaveCount(1);
  await expect(canvas.locator('[data-primitive-id]')).toHaveCount(14);

  const shape = (id: string) => canvas.locator(`[data-primitive-id="${id}"]`);
  // rect с поворотом — мировой path-параллелограмм, не `<rect>`.
  await expect(shape(TRANSFORM_IDS.tiltedRect).locator('path')).toHaveCount(1);
  await expect(shape(TRANSFORM_IDS.tiltedRect).locator('rect')).toHaveCount(0);
  // Identity-контроль пошёл прежней веткой: `<rect>` без path.
  await expect(shape(TRANSFORM_IDS.identityRect).locator('rect')).toHaveCount(
    1,
  );
  await expect(shape(TRANSFORM_IDS.identityRect).locator('path')).toHaveCount(
    0,
  );

  // Дуги: закрытая — дуга + хорда, открытая — только дуга (без Z).
  const closedArcD =
    (await shape(TRANSFORM_IDS.closedArc).locator('path').getAttribute('d')) ??
    '';
  expect(closedArcD, 'закрытая дуга: настоящая A').toMatch(/\sA\s/);
  expect(closedArcD, 'закрытая дуга: замкнута').toMatch(/Z$/);
  const openArcD =
    (await shape(TRANSFORM_IDS.openArc).locator('path').getAttribute('d')) ??
    '';
  expect(openArcD, 'открытая дуга: настоящая A').toMatch(/\sA\s/);
  expect(openArcD, 'открытая дуга: без замыкания').not.toMatch(/Z$/);

  // Путь с A и C под матрицей: и кубик, и дуга в мировом `d`.
  const pathD =
    (await shape(TRANSFORM_IDS.path).locator('path').getAttribute('d')) ?? '';
  expect(pathD, 'path: кубик C').toMatch(/\sC\s/);
  expect(pathD, 'path: дуга A').toMatch(/\sA\s/);
  await expect(shape(TRANSFORM_IDS.path).locator('path')).toHaveAttribute(
    'fill-rule',
    'evenodd',
  );

  // Полигон с дыркой и ломаная: мировые path с evenodd/обводкой.
  const polygonD =
    (await shape(TRANSFORM_IDS.polygon).locator('path').getAttribute('d')) ??
    '';
  expect(polygonD, 'полигон: дырка вторым контуром').toMatch(/Z M /);
  await expect(shape(TRANSFORM_IDS.polygon).locator('path')).toHaveAttribute(
    'fill-rule',
    'evenodd',
  );
  const polylineD =
    (await shape(TRANSFORM_IDS.polyline).locator('path').getAttribute('d')) ??
    '';
  expect(polylineD, 'ломаная: мировой path').toMatch(/^M /);
  expect(polylineD, 'ломаная: без замыкания').not.toMatch(/Z$/);

  // Метка с матрицей: поворот −10° и горизонтальный масштаб 1.3 (глифы не
  // наклоняются и не зеркалятся — только rotate + scale по X).
  const labelText = shape(TRANSFORM_IDS.label).locator('text');
  await expect(labelText).toHaveCount(1);
  const labelTransform = (await labelText.getAttribute('transform')) ?? '';
  expect(labelTransform, 'метка: поворот').toMatch(/rotate\(-10 /);
  expect(labelTransform, 'метка: масштаб X').toMatch(/scale\(1\.3 1\)/);

  // Группа: все три участника с матрицей (path + text с поворотом группы).
  // Угол и горизонтальный масштаб метки — из декомпозиции матрицы группы:
  // showcase — 12°/1, result — 25.937°/1.092 (R(15)·S(1.1,1) даёт shear).
  await expect(shape(TRANSFORM_IDS.groupRect).locator('path')).toHaveCount(1);
  await expect(shape(TRANSFORM_IDS.groupArc).locator('path')).toHaveCount(1);
  const [ga, gb, gc, gd] = groupMatrix;
  const groupScaleX = Math.hypot(ga, gb);
  const groupRatio = groupScaleX / ((ga * gd - gb * gc) / groupScaleX);
  const groupAngle =
    Math.round((Math.atan2(gb, ga) * 180 * 1000) / Math.PI) / 1000;
  const round3 = (value: number) => Math.round(value * 1000) / 1000;
  const groupLabelTransform =
    (await shape(TRANSFORM_IDS.groupLabel)
      .locator('text')
      .getAttribute('transform')) ?? '';
  expect(groupLabelTransform, 'метка группы: поворот группы').toMatch(
    new RegExp(`rotate\\(${groupAngle} `),
  );
  if (Math.abs(groupRatio - 1) > 1e-3) {
    expect(groupLabelTransform, 'метка группы: горизонтальный масштаб').toMatch(
      new RegExp(`scale\\(${round3(groupRatio)} 1\\)`),
    );
  }

  // Подписи зон, метки и токены: все на месте, ничего не потеряно.
  await expect(canvas.locator('[data-label-kind="zone"]')).toHaveCount(6);
  await expect(canvas.locator('[data-label-kind="label"]')).toHaveCount(4);
  await expect(canvas.locator('[data-token-id]')).toHaveCount(3);
  await expect(
    canvas.locator('[data-testid="token-hidden-marker"]'),
  ).toHaveCount(1);
  await expect(canvas.locator('[data-testid="token-hp-ring"]')).toHaveCount(3);
  // Read-only просмотрщик не рисует маркеры переходов (они только в редакторе).
  await expect(
    canvas.locator('[data-testid="scene-portal-marker"]'),
  ).toHaveCount(options.readOnly ? 0 : 1);
}

/** Токены с HP читаемы: подписи и HP-кольца есть в DOM и не обрезаны. */
export async function expectTokenLabelsReadable(page: Page): Promise<void> {
  const scope = await activeCanvas(page);
  for (const label of ['Mira Voss', 'Drowned guard']) {
    const tokenLabel = scope
      .locator(`[data-testid="token-label"]`)
      .filter({ hasText: label })
      .first();
    await expect(tokenLabel, `подпись токена «${label}»`).toBeVisible();
    const box = await tokenLabel.boundingBox();
    const canvasBox = await scope.boundingBox();
    expect(box, `bbox подписи «${label}»`).not.toBeNull();
    expect(canvasBox, 'bbox канваса').not.toBeNull();
    expect(
      box!.y,
      `подпись «${label}» не обрезана сверху`,
    ).toBeGreaterThanOrEqual(canvasBox!.y - 1);
    expect(
      box!.y + box!.height,
      `подпись «${label}» не обрезана снизу`,
    ).toBeLessThanOrEqual(canvasBox!.y + canvasBox!.height);
  }
  await expect(scope.locator('[data-testid="token-hp-ring"]')).toHaveCount(3);
}

/** Видимые подписи сцены (метки и зоны) целиком внутри канваса. */
export async function expectSceneLabelsInsideCanvas(
  page: Page,
  texts: readonly string[],
): Promise<void> {
  const canvas = await activeCanvas(page);
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox, 'bbox канваса').not.toBeNull();
  for (const text of texts) {
    const label = canvas.getByText(text, { exact: true }).first();
    await expect(label, `подпись «${text}» видна`).toBeVisible();
    const box = await label.boundingBox();
    expect(box, `bbox подписи «${text}»`).not.toBeNull();
    expect(box!.x, `«${text}» не обрезана слева`).toBeGreaterThanOrEqual(
      canvasBox!.x - 1,
    );
    expect(box!.y, `«${text}» не обрезана сверху`).toBeGreaterThanOrEqual(
      canvasBox!.y - 1,
    );
    expect(
      box!.x + box!.width,
      `«${text}» не обрезана справа`,
    ).toBeLessThanOrEqual(canvasBox!.x + canvasBox!.width + 1);
    expect(
      box!.y + box!.height,
      `«${text}» не обрезана снизу`,
    ).toBeLessThanOrEqual(canvasBox!.y + canvasBox!.height + 1);
  }
}

/** Экран стола/ТВ: сцена на месте, скрытый токен не утёк, HP-кольца видны. */
export async function expectDisplayTransformScene(
  page: Page,
  view: 'flat' | 'skew' | 'diorama',
): Promise<void> {
  const screen = page.getByTestId('display-screen');
  await expect(screen).toHaveAttribute('data-map-view', view);
  if (view === 'diorama') {
    await expect(page.getByTestId('diorama-svg')).toBeVisible();
    await expect(page.getByTestId('diorama-token')).toHaveCount(2);
    await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(2);
    await expect(page.getByTestId('diorama-token-label')).toHaveCount(2);
    await expect(page.getByTestId('diorama-svg')).not.toContainText('Shaman');
    await expect(page.getByTestId('diorama-svg')).toContainText(
      'Identity control',
    );
  } else {
    const map = page.getByTestId('display-scene');
    await expect(map).toBeVisible();
    await expect(map).toHaveAttribute('data-view', view);
    await expect(map.locator('[data-token-id]')).toHaveCount(2);
    await expect(map.locator('[data-testid="token-hp-ring"]')).toHaveCount(2);
    await expect(
      map.locator(`[data-token-id="${TRANSFORM_TOKEN_IDS.shaman}"]`),
    ).toHaveCount(0);
    await expect(map).not.toContainText('Shaman');
    await expect(map).toContainText('Identity control');
  }
  // Токены и инициатива не трансформировались: карточка врага (PC в
  // «На сцене» не входит) и строка инициативы на месте.
  await expect(page.getByTestId('display-stage-card')).toHaveCount(1);
  await expect(page.getByTestId('display-stage-card')).toContainText(
    'Drowned guard',
  );
  await expect(page.getByTestId('display-initiative')).toContainText('Round 2');
  await expect(page.getByTestId('display-initiative')).toContainText(
    'Mira Voss',
  );
}
