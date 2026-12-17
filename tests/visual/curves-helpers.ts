import { expect, type Page } from '@playwright/test';

import {
  CURVES_IDS,
  CURVES_PATCH,
  CURVES_SCENE_NAME,
} from '../support/visual-scene-curves';
import { openScratchScenesTab, seedScratchParty } from './editor-helpers';

/**
 * ─── LANDMARK: CURVES VISUAL HELPERS ──────────────────────────────────────
 * Общий сев и проверки отрисовки для desktop/mobile/tablet-спек сцены
 * «Curves showcase» (D74a). Фикстура PATCH-ится через API, поэтому кадр не
 * зависит от демо-столa и не трогает чужие снимки.
 */

export async function seedCurves(
  page: Page,
  context: Parameters<typeof seedScratchParty>[1],
): Promise<{ partyId: string; sceneId: string }> {
  const scratch = await seedScratchParty(page, context, {
    name: 'Curves showcase scratch',
    chapters: ['Chapter One'],
    standalone: [
      {
        name: CURVES_SCENE_NAME,
        chapter: 0,
        grid: { cols: 24, rows: 16 },
      },
    ],
  });
  const sceneId = scratch.sceneIds[CURVES_SCENE_NAME];
  expect(sceneId, 'сцена кривых создана').toBeTruthy();
  const patch = await page.request.patch(
    `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
    { headers: { 'If-Match': '*' }, data: CURVES_PATCH },
  );
  expect(patch.status(), 'PATCH сцены кривых').toBe(200);
  const active = await page.request.put(
    `/api/parties/${scratch.partyId}/active-scene`,
    { data: { sceneId } },
  );
  expect(active.status(), 'активная сцена').toBe(200);
  return { partyId: scratch.partyId, sceneId };
}

/** Открыть редактор сцены «Curves showcase» (галерея → карточка → редактор). */
export async function openCurvesEditor(
  page: Page,
  partyId: string,
): Promise<void> {
  await openScratchScenesTab(page, partyId);
  await page.getByTestId('scene-gallery-edit').first().click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();
}

/** Общие проверки отрисовки v7: дуги — честные `A`, пути — evenodd/слои. */
export async function expectCurvesRendered(page: Page): Promise<void> {
  // Только канвас: превью в галерее (за оверлеем/просмотром) рисует те же
  // группы примитивов и удвоило бы счётчики.
  const canvas = page.getByTestId('scene-canvas');
  await expect(canvas).toHaveCount(1);
  await expect(canvas.locator('[data-primitive-kind="arc"]')).toHaveCount(9);
  await expect(canvas.locator('[data-primitive-kind="path"]')).toHaveCount(4);

  for (const id of [...CURVES_IDS.closedArcs, ...CURVES_IDS.openArcs]) {
    const arc = canvas.locator(`[data-primitive-id="${id}"] path`);
    await expect(arc).toHaveCount(1);
    // Дуга печатается командой SVG `A`, а не ломаной из точек.
    await expect(arc).toHaveAttribute('d', /\sA\s/);
    await expect(arc).toHaveAttribute('fill-rule', 'evenodd');
  }
  // Замкнутые половины круга и эллипса закрываются хордой (`Z`).
  for (const id of CURVES_IDS.closedArcs) {
    await expect(
      canvas.locator(`[data-primitive-id="${id}"] path`),
    ).toHaveAttribute('d', /Z$/);
  }
  // Открытая стена — без замыкания.
  await expect(
    canvas.locator(`[data-primitive-id="${CURVES_IDS.openArcs[0]}"] path`),
  ).not.toHaveAttribute('d', /Z$/);

  // Замкнутые заливки — один evenodd-path: круг с дыркой-щелью (два
  // контура в одном `d`), кубический «боб» и мигрированная кривая.
  for (const id of [
    CURVES_IDS.paths[0],
    CURVES_IDS.paths[1],
    CURVES_IDS.paths[2],
  ]) {
    const shape = canvas.locator(`[data-primitive-id="${id}"]`);
    await expect(shape.locator('path')).toHaveCount(1);
    await expect(shape.locator('path')).toHaveAttribute('fill-rule', 'evenodd');
  }
  // У Window-заливки два замкнутых контура (круг + щель) в одном `d`.
  await expect(
    canvas.locator(`[data-primitive-id="${CURVES_IDS.paths[0]}"] path`),
  ).toHaveAttribute('d', /Z M /);
  // Смешанный path: заливка капсулы (evenodd, без обводки) + отдельная
  // обводка открытой волны; без `dash` пунктира нет.
  const mixed = canvas.locator(`[data-primitive-id="${CURVES_IDS.paths[3]}"]`);
  await expect(mixed.locator('path')).toHaveCount(2);
  await expect(mixed.locator('path[fill-rule="evenodd"]')).toHaveCount(1);
  await expect(mixed.locator('path[stroke]')).toHaveCount(1);
  await expect(mixed.locator('path[stroke-dasharray]')).toHaveCount(0);

  await expect(canvas.locator('path[d*="A "]').first()).toBeVisible();
}
