import { expect, type Page } from '@playwright/test';

import type { ScenePatch } from '@/lib/scene';

import {
  CSG_IDS,
  CSG_PATCH,
  CSG_SCENE_NAME,
} from '../support/visual-scene-csg';
import { openScratchScenesTab, seedScratchParty } from './editor-helpers';

/**
 * ─── LANDMARK: CSG VISUAL HELPERS ─────────────────────────────────────────
 * Сев сцены «Boolean showcase», выбор операндов мышью (rect, Shift+ellipse,
 * Shift+circle), проверки превью и результата точного вычитания для
 * desktop/tablet/mobile-спек (D74b). Кадры не зависят от демо-стола: фикстура
 * PATCH-ится в отдельном временном столе, общие фикстуры не трогаются.
 */

function previewFigure(page: Page, kind: 'merge' | 'subtract') {
  return page.getByTestId(`boolean-preview-${kind}`);
}

/** Мировые координаты клика: доля от bbox примитива на канвасе. */
async function clickPrimitive(
  page: Page,
  id: string,
  fx: number,
  fy: number,
): Promise<void> {
  const box = await page
    .getByTestId('scene-canvas')
    .locator(`[data-primitive-id="${id}"]`)
    .boundingBox();
  expect(box, `примитив ${id} виден на канвасе`).not.toBeNull();
  await page.mouse.click(box!.x + box!.width * fx, box!.y + box!.height * fy);
}

export async function seedBooleanScene(
  page: Page,
  context: Parameters<typeof seedScratchParty>[1],
  patch: ScenePatch = CSG_PATCH,
): Promise<{ partyId: string; sceneId: string }> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Boolean showcase scratch',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: CSG_SCENE_NAME,
        chapter: 0,
        grid: { cols: 24, rows: 16 },
      },
    ],
  });
  const sceneId = scratch.sceneIds[CSG_SCENE_NAME];
  expect(sceneId, 'сцена Boolean создана').toBeTruthy();
  const patched = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: patch },
  );
  expect(patched.status(), 'PATCH сцены Boolean').toBe(200);
  const active = await page.request.put(
    `/api/parties/${scratch.partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(active.status(), 'активная сцена').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

/** Открыть редактор сцены «Boolean showcase» (галерея → карточка → редактор). */
export async function openBooleanEditor(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await page.getByTestId('scene-gallery-edit').first().click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

/**
 * Выбрать три операнда: rect (нижний, база), Shift+ellipse, Shift+circle.
 * Точки клика выбраны вне перекрытий: (3.2, 11.5) в rect вне круга, центр
 * эллипса (14, 8) вне rect, центр круга (7, 8) — верхний над rect.
 */
export async function selectBooleanOperands(page: Page): Promise<void> {
  await clickPrimitive(page, CSG_IDS.rect, 0.12, 0.85);
  await page.keyboard.down('Shift');
  await clickPrimitive(page, CSG_IDS.ellipse, 0.5, 0.5);
  await clickPrimitive(page, CSG_IDS.circle, 0.5, 0.5);
  await page.keyboard.up('Shift');
}

/** На планшете панель свойств закрыта до выбора; открыть её кнопкой. */
export async function openBooleanPanel(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  if (!(await panel.isVisible())) {
    await page.getByTestId('scene-editor-properties-toggle').click();
  }
  await expect(panel).toBeVisible();
}

export async function closeBooleanPanel(page: Page): Promise<void> {
  await page.getByTestId('scene-editor-properties-toggle').click();
  await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
}

function parseViewBox(value: string | null): number[] {
  expect(value, 'viewBox превью задан').toBeTruthy();
  return value!.split(' ').map(Number);
}

/**
 * Проверить панель Boolean: 3 операнда, база по умолчанию — нижний rect,
 * оба превью непустые и обрезаны по границам результата, в превью только
 * новые фигуры (без подписей и операндов), дуги настоящие (`A`), у вычитания
 * есть дыра (два контура). Возвращает `d` превью — применённый результат
 * обязан совпасть с ним.
 */
export async function expectBooleanPreviews(
  page: Page,
): Promise<{ mergeD: string; subtractD: string }> {
  await expect(page.getByTestId('boolean-controls')).toBeVisible();
  const options = page.getByTestId('boolean-base-option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0)).toHaveAttribute('data-base-id', CSG_IDS.rect);
  await expect(options.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(options.nth(1)).toHaveAttribute('aria-pressed', 'false');

  const merge = previewFigure(page, 'merge');
  const subtract = previewFigure(page, 'subtract');
  await expect(merge).toBeVisible();
  await expect(subtract).toBeVisible();
  await expect(merge).not.toHaveAttribute('data-empty', 'true');
  await expect(subtract).not.toHaveAttribute('data-empty', 'true');
  await expect(subtract).toHaveAttribute('data-base-id', CSG_IDS.rect);

  const ds: Record<'merge' | 'subtract', string> = { merge: '', subtract: '' };
  for (const kind of ['merge', 'subtract'] as const) {
    const figure = previewFigure(page, kind);
    const svg = figure.getByTestId('display-scene');
    await expect(svg).toBeVisible();
    // Только результат операции: ни операндов, ни подписей сцены.
    await expect(figure.locator('[data-primitive-kind="path"]')).toHaveCount(1);
    await expect(figure.locator('[data-primitive-kind="rect"]')).toHaveCount(0);
    await expect(figure.locator('[data-primitive-kind="ellipse"]')).toHaveCount(
      0,
    );
    await expect(figure.locator('[data-primitive-kind="label"]')).toHaveCount(
      0,
    );
    // Только фигура результата: в SVG есть ещё фоновая сетка (`<path>`), она
    // не примитив и не должна попадать под проверку дуг/контуров.
    const shape = figure.locator('[data-primitive-kind="path"] path');
    await expect(shape).toHaveCount(1);
    await expect(shape).toHaveAttribute('fill-rule', 'evenodd');
    const d = (await shape.getAttribute('d')) ?? '';
    expect(d, `превью ${kind}: настоящая дуга A`).toMatch(/\sA\s/);
    ds[kind] = d;
  }
  // Merge: rect + правый выступ эллипса = один контур с одной дугой.
  expect((ds.merge.match(/ A /g) ?? []).length, 'merge: одна дуга').toBe(1);
  expect(ds.merge, 'merge: один контур').not.toMatch(/Z M /);
  // Subtract: вырез эллипса + круглая дыра из двух полудуг = 3 A, 2 контура.
  expect((ds.subtract.match(/ A /g) ?? []).length, 'subtract: три дуги').toBe(
    3,
  );
  expect(ds.subtract, 'subtract: дыра вторым контуром').toMatch(/Z M /);

  // Crop превью — точные границы результата + 0.6 клетки запаса (40 px/клетка):
  // merge 2…18 × 3…13 → 688×448, subtract 2…12 × 3…13 → 448×448.
  const mergeBox = parseViewBox(
    await merge.getByTestId('display-scene').getAttribute('viewBox'),
  );
  expect(mergeBox[0]).toBeCloseTo(56, 1);
  expect(mergeBox[1]).toBeCloseTo(96, 1);
  expect(mergeBox[2]).toBeCloseTo(688, 1);
  expect(mergeBox[3]).toBeCloseTo(448, 1);
  const subtractBox = parseViewBox(
    await subtract.getByTestId('display-scene').getAttribute('viewBox'),
  );
  expect(subtractBox[0]).toBeCloseTo(56, 1);
  expect(subtractBox[1]).toBeCloseTo(96, 1);
  expect(subtractBox[2]).toBeCloseTo(448, 1);
  expect(subtractBox[3]).toBeCloseTo(448, 1);

  await expect(page.getByTestId('boolean-apply-merge')).toBeEnabled();
  await expect(page.getByTestId('boolean-apply-subtract')).toBeEnabled();
  return { mergeD: ds.merge, subtractD: ds.subtract };
}

/**
 * Применить «Вычесть» и проверить результат в редакторе: операнды исчезли,
 * остался один `path` с дугами и дырой, его `d` совпадает с превью (превью
 * и применение — один движок), подписи сцены на месте.
 */
export async function applyBooleanSubtract(
  page: Page,
  expectedD?: string,
): Promise<void> {
  await page.getByTestId('boolean-apply-subtract').click();
  await expect(page.getByTestId('boolean-controls')).toHaveCount(0);
  await expectBooleanResultOnCanvas(page, expectedD);
}

/** Результат точного вычитания на канвасе (редактор, планшет, просмотр). */
export async function expectBooleanResultOnCanvas(
  page: Page,
  expectedD?: string,
): Promise<void> {
  const canvas = page.getByTestId('scene-canvas');
  await expect(canvas).toHaveCount(1);
  await expect(canvas.locator('[data-primitive-kind="rect"]')).toHaveCount(0);
  await expect(canvas.locator('[data-primitive-kind="ellipse"]')).toHaveCount(
    0,
  );
  const shapes = canvas.locator('[data-primitive-kind="path"]');
  await expect(shapes).toHaveCount(1);
  const path = shapes.locator('path');
  await expect(path).toHaveCount(1);
  await expect(path).toHaveAttribute('fill-rule', 'evenodd');
  const d = (await path.getAttribute('d')) ?? '';
  expect(d, 'результат содержит дугу выреза').toMatch(/\sA\s/);
  expect(d, 'результат содержит дыру').toMatch(/Z M /);
  expect((d.match(/ A /g) ?? []).length, 'результат: три дуги').toBe(3);
  if (expectedD !== undefined) {
    expect(d, 'применённый результат совпадает с превью').toBe(expectedD);
  }
  // Подписи сцены остались (title + hint), операнды заменены результатом.
  await expect(canvas.locator('[data-primitive-kind="label"]')).toHaveCount(2);
}
