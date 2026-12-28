import { expect, type BrowserContext, type Page } from '@playwright/test';

import type {
  SceneArcPrimitive,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '@/lib/scene';

import {
  VERTEX_EXPECT,
  VERTEX_GRID,
  VERTEX_IDS,
  VERTEX_SCENE_NAME,
  vertexScenePatch,
} from '../support/scene-vertex-visual';
import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
  saveSceneEditor,
  sceneWorldToClient,
  seedScratchParty,
} from './editor-helpers';

/**
 * ─── LANDMARK: VERTEX EDIT VISUAL HELPERS ─────────────────────────────────
 * Сев временного стола со сценой «Vertex workshop», открытие полноэкранного
 * редактора, перевод мировых клеток в координаты окна (общий
 * `sceneWorldToClient`), клики/ПКМ/двойной клик по фигурам, перетаскивание
 * ручки и проверки оверлея. Мировые точки и ожидания — в
 * `tests/support/scene-vertex-visual.ts`, чтобы спека не угадывала геометрию.
 *
 * Кадры не зависят от демо-стола: фикстура PATCH-ится в отдельном временном
 * столе, как у трансформаций и ножа.
 */

const SCENE_URL = (partyId: string, sceneId: string) =>
  `/api/parties/${partyId}/scenes/${sceneId}`;

/** Временный стол со сценой «Vertex workshop» (PATCH с фикстурой). */
export async function seedVertexScenes(
  page: Page,
  context: BrowserContext,
): Promise<{ partyId: string; sceneId: string }> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Vertex hall scratch',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: VERTEX_SCENE_NAME,
        grid: VERTEX_GRID,
        background: 'stone-dark',
      },
    ],
  });
  const sceneId = scratch.sceneIds[VERTEX_SCENE_NAME];
  expect(sceneId, 'сцена Vertex workshop создана').toBeTruthy();
  const response = await page.request.patch(
    SCENE_URL(scratch.partyId, sceneId),
    {
      headers: { 'If-Match': '*' },
      data: vertexScenePatch(),
    },
  );
  expect(response.status(), 'PATCH сцены Vertex workshop').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

/** Открыть полноэкранный редактор сцены «Vertex workshop». */
export async function openVertexEditor(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await openSceneEditorFromGallery(page, VERTEX_SCENE_NAME);
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
  await expect(
    page.locator(`[data-primitive-id="${VERTEX_IDS.polygon}"]`),
  ).toBeVisible();
}

/** Мировая клетка → координаты окна. */
export function vertexWorldToClient(
  page: Page,
  point: ScenePoint,
): Promise<{ x: number; y: number }> {
  return sceneWorldToClient(page, VERTEX_GRID, point);
}

export async function clickVertexWorld(
  page: Page,
  point: ScenePoint,
): Promise<void> {
  const client = await vertexWorldToClient(page, point);
  await page.mouse.click(client.x, client.y);
}

export async function rightClickVertexWorld(
  page: Page,
  point: ScenePoint,
): Promise<void> {
  const client = await vertexWorldToClient(page, point);
  await page.mouse.click(client.x, client.y, { button: 'right' });
}

export async function doubleClickVertexWorld(
  page: Page,
  point: ScenePoint,
): Promise<void> {
  const client = await vertexWorldToClient(page, point);
  await page.mouse.dblclick(client.x, client.y);
}

/** Кнопка ручки по `data-handle-id`. */
export function vertexHandleLocator(page: Page, handleId: string) {
  return page.locator(
    `[data-testid="scene-vertex-handle"][data-handle-id="${handleId}"]`,
  );
}

/**
 * Оверлей ручек для vertex-вида: ровно ожидаемые ручки, без рамки и
 * resize/rotate-ручек трансформации (у polygon/polyline/path/arc — только
 * вершины; числовой поворот/масштаб остаётся в инспекторе).
 */
export async function expectVertexHandles(
  page: Page,
  kind: 'polygon' | 'path' | 'arc',
  ids: string[],
): Promise<void> {
  const overlay = page.getByTestId('scene-vertex-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('data-vertex-kind', kind);
  await expect(overlay).toHaveAttribute('aria-label', 'Shape handles');
  await expect(page.getByTestId('scene-vertex-handle')).toHaveCount(ids.length);
  for (const id of ids) {
    await expect(vertexHandleLocator(page, id), `ручка ${id}`).toHaveCount(1);
  }
  await expect(page.getByTestId('scene-transform-frame')).toHaveCount(0);
  await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
  await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(0);
}

/** Ручка нарисована в ожидаемой мировой точке (центр кнопки). */
export async function expectHandleAt(
  page: Page,
  handleId: string,
  world: ScenePoint,
  tolerancePx = 3,
): Promise<void> {
  const expected = await vertexWorldToClient(page, world);
  const box = await vertexHandleLocator(page, handleId).boundingBox();
  expect(box, `ручка ${handleId} видна`).not.toBeNull();
  const center = {
    x: box!.x + box!.width / 2,
    y: box!.y + box!.height / 2,
  };
  expect(
    Math.abs(center.x - expected.x),
    `${handleId}: x ${center.x} vs ${expected.x}`,
  ).toBeLessThanOrEqual(tolerancePx);
  expect(
    Math.abs(center.y - expected.y),
    `${handleId}: y ${center.y} vs ${expected.y}`,
  ).toBeLessThanOrEqual(tolerancePx);
}

/**
 * Протяжка ручки из мировой точки `from` в `to`. Обе точки переводятся в
 * клиентские координаты, поэтому дельта указателя равна мировой дельте и
 * снап/округление ops предсказуемы.
 */
export async function dragVertexHandle(
  page: Page,
  from: ScenePoint,
  to: ScenePoint,
  steps = 8,
): Promise<void> {
  const start = await vertexWorldToClient(page, from);
  const target = await vertexWorldToClient(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(
      start.x + ((target.x - start.x) * step) / steps,
      start.y + ((target.y - start.y) * step) / steps,
    );
  }
  await page.mouse.up();
}

/** Все ручки лежат внутри видимой области канваса (не обрезаны краем). */
export async function expectHandlesInsideCanvas(page: Page): Promise<void> {
  const canvas = await page.getByTestId('scene-canvas').boundingBox();
  expect(canvas, 'канвас виден').not.toBeNull();
  const handles = await page.getByTestId('scene-vertex-handle').all();
  expect(handles.length).toBeGreaterThan(0);
  for (const handle of handles) {
    const box = await handle.boundingBox();
    expect(box, 'ручка видна').not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(canvas!.x - 1);
    expect(box!.y).toBeGreaterThanOrEqual(canvas!.y - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(
      canvas!.x + canvas!.width + 1,
    );
    expect(box!.y + box!.height).toBeLessThanOrEqual(
      canvas!.y + canvas!.height + 1,
    );
  }
}

/**
 * Подсказка о ручках вершин: InfoTip в строке тулбара. Проверяем, что строка
 * не раздувается длинным текстом (≤ ~60 px), что кнопка — в строке контекста,
 * доступное имя, открытие с клавиатуры (Enter), текст в поповере и закрытие
 * по Esc с возвратом фокуса; после вызова поповер закрыт.
 */
export async function expectVertexHint(
  page: Page,
  text: string | RegExp,
): Promise<void> {
  const trigger = page.getByTestId('scene-vertex-hint');
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-label', /handles|ручк/i);
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  const row = page.getByTestId('scene-toolbar-context');
  await expect(row.getByTestId('scene-vertex-hint')).toBeVisible();
  const rowBox = await row.boundingBox();
  expect(rowBox, 'bbox строки контекста тулбара').not.toBeNull();
  expect(
    rowBox!.height,
    'строка тулбара с InfoTip не выше 60 px',
  ).toBeLessThanOrEqual(60);
  const content = page.getByTestId('scene-vertex-hint-content');
  await expect(content).toHaveCount(0);

  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(content).toBeVisible();
  await expect(content).toHaveAttribute('role', 'dialog');
  await expect(content).toContainText(text);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Escape');
  await expect(content).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  // Возврат фокуса проверен; для кадра снимаем фокус с иконки, чтобы
  // focus-visible ring не попадал в эталон.
  await trigger.evaluate((element) => {
    if (element instanceof HTMLElement) element.blur();
  });
}

/** Прочитать сцену через API (после сохранения). */
export async function readVertexScene(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<SceneRecord> {
  const response = await page.request.get(SCENE_URL(partyId, sceneId));
  expect(response.ok(), 'чтение сцены').toBe(true);
  return ((await response.json()) as { scene: SceneRecord }).scene;
}

/** Примитив по id; отсутствие — ошибка теста. */
function primitiveOf(scene: SceneRecord, id: string): ScenePrimitive {
  const found = scene.primitives.find((item) => item.id === id);
  if (!found) throw new Error(`primitive ${id} not found`);
  return found;
}

export function polygonOf(
  scene: SceneRecord,
): Extract<ScenePrimitive, { kind: 'polygon' }> {
  const shape = primitiveOf(scene, VERTEX_IDS.polygon);
  if (shape.kind !== 'polygon') throw new Error('polygon expected');
  return shape;
}

export function pathOf(scene: SceneRecord): ScenePathPrimitive {
  const shape = primitiveOf(scene, VERTEX_IDS.path);
  if (shape.kind !== 'path') throw new Error('path expected');
  return shape;
}

export function arcOf(scene: SceneRecord): SceneArcPrimitive {
  const shape = primitiveOf(scene, VERTEX_IDS.arc);
  if (shape.kind !== 'arc') throw new Error('arc expected');
  return shape;
}

/** Точки полигона из сохранённой сцены. */
export function polygonPointsOf(scene: SceneRecord): ScenePoint[] {
  return polygonOf(scene).points;
}

/**
 * Drag вершины 2 полигона (7,2)→(7.5,1.5), undo/redo и сохранение: общий шаг
 * desktop/tablet-сценариев. Возвращает точки сохранённого полигона.
 */
export async function dragPolygonVertexAndUndo(
  page: Page,
  partyId: string,
  sceneId: string,
): Promise<ScenePoint[]> {
  await dragVertexHandle(page, { x: 7, y: 2 }, VERTEX_EXPECT.polygonMoved);
  await expectHandleAt(page, 'poly:0:1', VERTEX_EXPECT.polygonMoved);
  await expect(page.getByTestId('gm-run-undo')).toBeEnabled();
  await page.getByTestId('gm-run-undo').click();
  await expectHandleAt(page, 'poly:0:1', { x: 7, y: 2 });
  await page.getByTestId('gm-run-redo').click();
  await expectHandleAt(page, 'poly:0:1', VERTEX_EXPECT.polygonMoved);
  await saveSceneEditor(page);
  return polygonPointsOf(await readVertexScene(page, partyId, sceneId));
}
