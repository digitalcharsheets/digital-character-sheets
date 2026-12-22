import { expect, test } from '@playwright/test';

import {
  TRANSFORM_CLICK_POINTS,
  TRANSFORM_GROUP_FRAMES,
  TRANSFORM_GROUP_ID,
  TRANSFORM_IDS,
  TRANSFORM_RECT_MATRIX,
  TRANSFORM_RECT_ROTATED_MATRIX,
  TRANSFORM_RESULT_MATRICES,
} from '../support/scene-transform';
import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  applyTransform,
  closeTransformEditor,
  decomposeMatrix,
  dragResizeHandle,
  dragRotateHandle,
  expectDisplayTransformScene,
  expectFrameGeometry,
  expectFrameWorldBounds,
  expectNonTransformablesUnchanged,
  expectResetControl,
  expectSceneLabelsInsideCanvas,
  expectTokenLabelsReadable,
  expectTransformCanvas,
  expectTransformFields,
  expectTransformHandles,
  openTransformDisplay,
  openTransformEditor,
  openTransformViewer,
  portalMarkerBox,
  primitiveMatrix,
  readTransformFields,
  readTransformScene,
  saveTransformScene,
  seedTransformScenes,
  selectTransformGroup,
  selectTransformSingle,
  transformFrameWorldPoints,
} from './transform-helpers';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Прямоугольники пересекаются больше чем на 1 px (допуск на субпиксели). */
function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}

/**
 * ─── LANDMARK: TRANSFORM VISUAL SCENARIO ──────────────────────────────────
 * Аффинная трансформация сцены (scene v8) на своих временных сценах:
 * редактор — полная группа (мировая рамка, 4 ручки, rotate, нейтральные
 * поля), числовая команда группы (Angle 15, Scale X 110) с сохранением и
 * повторным открытием, одиночная трансформированная фигура (ориентированная
 * рамка и декомпозиция полей), поворот ручкой с Shift и «Сбросить»;
 * ТВ flat/skew/диорама; телефон — read-only просмотрщик результата и экран
 * стола. Данные фикстуры PATCH-ятся в отдельном столе, общие эталоны и
 * демо-стол не трогаются.
 */

test.describe('аффинная трансформация сцены', () => {
  test(
    'desktop: полная группа — мировая рамка, 4 ручки, rotate и нейтральные поля',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedTransformScenes(page, context);
      await openTransformEditor(page, partyId);
      await expectTransformCanvas(page);

      await selectTransformGroup(page);
      await expectTransformHandles(page, 'group');
      await expectFrameGeometry(page, 'axis-aligned');
      await expectFrameWorldBounds(page, TRANSFORM_GROUP_FRAMES.showcase);

      const panel = page.getByTestId('scene-transform-panel');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Transform');
      await expect(panel).toContainText('Group transform is relative');
      // Группа стартует с нейтрали: поля — относительная команда в мире.
      await expectTransformFields(page, {
        angle: 0,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      // «Сбросить» есть только у одиночной фигуры.
      await expectResetControl(page, 'absent');
      await expect(page.getByTestId('scene-transform-apply')).toBeEnabled();

      await expectTokenLabelsReadable(page);
      await expectSceneLabelsInsideCanvas(page, [
        'Tilted deck',
        'Skewed pool',
        'Crescent hazard',
        'Gallery group',
        'Identity control',
        'Affine label',
        'AFFINE TRANSFORM · v8',
      ]);
      await expectNoRawI18nKeys(page, 'редактор с группой (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'группа выбрана: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-group-desktop-en.png', {
        maskAvatar: false,
      });
    },
  );

  test(
    'desktop: числовая трансформация группы (Angle 15, Scale X 110) → Apply → сохранение',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, showcaseId } = await seedTransformScenes(page, context);
      const before = await readTransformScene(page, partyId, showcaseId);
      await openTransformEditor(page, partyId);
      await selectTransformGroup(page);
      const portalBefore = await portalMarkerBox(page);

      await applyTransform(page, { angle: 15, scaleX: 110 });

      // После применения группа та же, поля снова нейтральны, мир изменился.
      await expect(page.getByTestId('scene-transform-overlay')).toHaveAttribute(
        'data-frame-kind',
        'group',
      );
      await expectTransformHandles(page, 'group');
      await expectFrameGeometry(page, 'axis-aligned');
      await expectTransformFields(page, {
        angle: 0,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      // Портал не трансформируется вместе с группой: маркер на месте.
      const portalAfter = await portalMarkerBox(page);
      expect(
        Math.abs(portalAfter.x - portalBefore.x) +
          Math.abs(portalAfter.y - portalBefore.y),
        'маркер портала после трансформации группы',
      ).toBeLessThanOrEqual(1);

      await saveTransformScene(page);
      const applied = await readTransformScene(page, partyId, showcaseId);
      for (const id of [
        TRANSFORM_IDS.groupRect,
        TRANSFORM_IDS.groupArc,
        TRANSFORM_IDS.groupLabel,
      ]) {
        const primitive = applied.primitives.find((item) => item.id === id)!;
        expect(primitive.groupId, `groupId участника ${id}`).toBe(
          TRANSFORM_GROUP_ID,
        );
        const original = before.primitives.find((item) => item.id === id)!;
        // Локальная геометрия не переписана: изменилась только матрица.
        const { matrix: _m, ...local } = primitive;
        const { matrix: _o, ...originalLocal } = original;
        expect(local, `локальная геометрия ${id}`).toEqual(originalLocal);
      }
      expectGroupResultMatrices(applied);
      expectNonTransformablesUnchanged(before, applied);
      // Герой и остальные фигуры этой командой не тронуты.
      expect(
        applied.primitives.find((item) => item.id === TRANSFORM_IDS.heroEllipse)
          ?.matrix,
        'герой не входит в группу',
      ).toEqual(
        before.primitives.find((item) => item.id === TRANSFORM_IDS.heroEllipse)
          ?.matrix,
      );
      expect(
        applied.primitives.find(
          (item) => item.id === TRANSFORM_IDS.identityRect,
        )?.matrix,
        'identity-контроль остаётся без матрицы',
      ).toBeUndefined();

      await expectNoRawI18nKeys(page, 'группа применена (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'группа применена: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(
        page,
        'scene-transform-group-applied-desktop-en.png',
        { maskAvatar: false },
      );

      // Повторное открытие редактора: мир и рамка приходят с сервера.
      await closeTransformEditor(page);
      await openTransformEditor(page, partyId);
      await selectTransformGroup(page);
      await expectTransformHandles(page, 'group');
      await expectFrameGeometry(page, 'axis-aligned');
      await expectFrameWorldBounds(page, TRANSFORM_GROUP_FRAMES.result);
      await expectTransformFields(page, {
        angle: 0,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
    },
  );

  test(
    'desktop: одиночная трансформированная фигура — ориентированная рамка и декомпозиция полей',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedTransformScenes(page, context);
      await openTransformEditor(page, partyId);
      await expectTransformCanvas(page);
      await selectTransformSingle(page, TRANSFORM_CLICK_POINTS.heroEllipse);
      await expectTransformHandles(page, 'single');
      await expectFrameGeometry(page, 'oriented');

      const panel = page.getByTestId('scene-transform-panel');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Reset returns its local geometry');
      // Декомпозиция `R(20°)·S(120%, 85%)·K(12°)` — поля показывают её.
      await expect(panel).toContainText('Angle (°)');
      await expect(panel).toContainText('Scale X (%)');
      await expect(panel).toContainText('Scale Y (%)');
      await expect(panel).toContainText('Skew X (°)');
      await expectTransformFields(page, {
        angle: 20,
        scaleX: 120,
        scaleY: 85,
        skewX: 12,
      });
      await expectResetControl(page, 'single');

      await expectNoRawI18nKeys(page, 'одиночная фигура (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'одиночная фигура: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-single-desktop-en.png', {
        maskAvatar: false,
      });
    },
  );

  test(
    'desktop: поворот ручкой с Shift (15°), undo/redo и «Сбросить»',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, showcaseId } = await seedTransformScenes(page, context);
      const before = await readTransformScene(page, partyId, showcaseId);
      await openTransformEditor(page, partyId);
      await selectTransformSingle(page, TRANSFORM_CLICK_POINTS.tiltedRect);
      await expectTransformHandles(page, 'single');
      await expectFrameGeometry(page, 'oriented');
      await expectTransformFields(page, {
        angle: 30,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      await expectResetControl(page, 'single');
      // До жеста матрица — ровно фикстурный поворот 30°.
      expectMatrixClose(
        before.primitives.find((item) => item.id === TRANSFORM_IDS.tiltedRect)
          ?.matrix,
        TRANSFORM_RECT_MATRIX,
        'tiltedRect до жеста',
      );

      // Shift держит шаг 15°: 30° → 45°, одна матрица на всю фигуру.
      await dragRotateHandle(page, 15, { shift: true });
      await expectTransformFields(page, {
        angle: 45,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      await expectFrameGeometry(page, 'oriented');
      await expectNoRawI18nKeys(page, 'поворот ручкой (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'поворот ручкой: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-rotate-desktop-en.png', {
        maskAvatar: false,
      });

      await saveTransformScene(page);
      const rotated = await readTransformScene(page, partyId, showcaseId);
      expectMatrixClose(
        rotated.primitives.find((item) => item.id === TRANSFORM_IDS.tiltedRect)
          ?.matrix,
        TRANSFORM_RECT_ROTATED_MATRIX,
        'tiltedRect после поворота',
      );

      // Один жест — один шаг undo: откат возвращает 30°, redo — снова 45°.
      await page.getByTestId('scene-undo').click();
      await expectTransformFields(page, {
        angle: 30,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      await page.getByTestId('scene-redo').click();
      await expectTransformFields(page, {
        angle: 45,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });

      // «Сбросить» снимает матрицу: локальная форма и axis-aligned рамка.
      await page.getByTestId('scene-transform-reset').click();
      await expectTransformFields(page, {
        angle: 0,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      await expectResetControl(page, 'disabled');
      await expectFrameGeometry(page, 'axis-aligned');
      await expectNoRawI18nKeys(page, 'сброс трансформации (en)');
      expect(
        await blockingViolations(page),
        'сброс трансформации: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-reset-desktop-en.png', {
        maskAvatar: false,
      });

      await saveTransformScene(page);
      const reset = await readTransformScene(page, partyId, showcaseId);
      const resetPrimitive = reset.primitives.find(
        (item) => item.id === TRANSFORM_IDS.tiltedRect,
      )!;
      expect(
        resetPrimitive.matrix,
        'матрица снята после сброса',
      ).toBeUndefined();
      const originalRect = before.primitives.find(
        (item) => item.id === TRANSFORM_IDS.tiltedRect,
      )!;
      // Сброс снимает матрицу и возвращает исходную локальную геометрию.
      const { matrix: _originalMatrix, ...originalLocal } = originalRect;
      expect(resetPrimitive, 'локальная форма возвращена').toEqual(
        originalLocal,
      );
      expectNonTransformablesUnchanged(before, reset);
    },
  );

  test(
    'desktop: resize — группа в мировых осях (Shift) и одиночная фигура в локальных',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, showcaseId } = await seedTransformScenes(page, context);
      const before = await readTransformScene(page, partyId, showcaseId);
      await openTransformEditor(page, partyId);
      await selectTransformGroup(page);
      await expectTransformHandles(page, 'group');
      const frameBefore = await transformFrameWorldPoints(page);

      // Shift у группы — равномерный масштаб в мировых осях без shear.
      await dragResizeHandle(page, 'se', { x: 0.5, y: 0.5 }, { shift: true });
      await expectTransformFields(page, {
        angle: 0,
        scaleX: 100,
        scaleY: 100,
        skewX: 0,
      });
      await expectFrameGeometry(page, 'axis-aligned');
      const frameAfter = await transformFrameWorldPoints(page);
      // Закреплён противоположный угол (nw), обе стороны выросли одинаково.
      expect(
        Math.abs(frameAfter[0].x - frameBefore[0].x),
        'nw закреплён по X',
      ).toBeLessThanOrEqual(0.05);
      expect(
        Math.abs(frameAfter[0].y - frameBefore[0].y),
        'nw закреплён по Y',
      ).toBeLessThanOrEqual(0.05);
      const ratioX =
        (frameAfter[1].x - frameAfter[0].x) /
        (frameBefore[1].x - frameBefore[0].x);
      const ratioY =
        (frameAfter[3].y - frameAfter[0].y) /
        (frameBefore[3].y - frameBefore[0].y);
      expect(ratioX, 'группа выросла по X').toBeGreaterThan(1.05);
      expect(ratioY, 'группа выросла по Y').toBeGreaterThan(1.05);
      expect(
        Math.abs(ratioX - ratioY),
        'Shift: равномерный масштаб без перекоса',
      ).toBeLessThanOrEqual(0.02);
      await expectNoRawI18nKeys(page, 'resize группы (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'resize группы: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(
        page,
        'scene-transform-resize-group-desktop-en.png',
        {
          maskAvatar: false,
        },
      );

      await saveTransformScene(page);
      const resizedGroup = await readTransformScene(page, partyId, showcaseId);
      const oldGroupMatrix = primitiveMatrix(before, TRANSFORM_IDS.groupRect);
      const newGroupMatrix = primitiveMatrix(
        resizedGroup,
        TRANSFORM_IDS.groupRect,
      );
      expect(oldGroupMatrix, 'матрица группы до resize').toBeDefined();
      expect(newGroupMatrix, 'матрица группы после resize').toBeDefined();
      const factor = newGroupMatrix![0] / oldGroupMatrix![0];
      expect(factor, 'множитель равномерного масштаба').toBeGreaterThan(1.05);
      for (const id of [
        TRANSFORM_IDS.groupRect,
        TRANSFORM_IDS.groupArc,
        TRANSFORM_IDS.groupLabel,
      ]) {
        const oldMatrix = primitiveMatrix(before, id)!;
        const newMatrix = primitiveMatrix(resizedGroup, id)!;
        // D = T(A)·S(f,f)·T(−A) ⇒ линейная часть M_i' = f · M_i; shear нет.
        for (let index = 0; index < 4; index += 1) {
          expect(
            Math.abs(newMatrix[index] - factor * oldMatrix[index]),
            `линейная часть ${id}[${index}]`,
          ).toBeLessThanOrEqual(1e-4);
        }
        expect(
          Math.abs(newMatrix[0] * newMatrix[2] + newMatrix[1] * newMatrix[3]),
          `колонки ${id} ортогональны (без shear)`,
        ).toBeLessThanOrEqual(1e-4);
        expect(
          resizedGroup.primitives.find((item) => item.id === id)?.groupId,
          `groupId ${id}`,
        ).toBe(TRANSFORM_GROUP_ID);
      }
      expectNonTransformablesUnchanged(before, resizedGroup);

      // Одиночная повёрнутая фигура: resize в её локальных осях — тянем se
      // по локальной диагонали (+0.5, +0.5), угол и наклон не меняются.
      await selectTransformSingle(page, TRANSFORM_CLICK_POINTS.tiltedRect);
      await expectTransformHandles(page, 'single');
      await expectFrameGeometry(page, 'oriented');
      const radians = (30 * Math.PI) / 180;
      await dragResizeHandle(page, 'se', {
        x: (Math.cos(radians) - Math.sin(radians)) * 0.5,
        y: (Math.sin(radians) + Math.cos(radians)) * 0.5,
      });
      await expectFrameGeometry(page, 'oriented');
      const fields = await readTransformFields(page);
      expect(fields.angle, 'угол локальной фигуры сохранён').toBeCloseTo(30, 0);
      expect(fields.skewX, 'наклон не появился').toBeCloseTo(0, 0);
      expect(fields.scaleX, 'масштаб X вырос').toBeGreaterThan(108);
      expect(fields.scaleY, 'масштаб Y вырос').toBeGreaterThan(115);
      await expectNoRawI18nKeys(page, 'resize одиночной фигуры (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'resize одиночной: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(
        page,
        'scene-transform-resize-single-desktop-en.png',
        { maskAvatar: false },
      );

      await saveTransformScene(page);
      const resizedSingle = await readTransformScene(page, partyId, showcaseId);
      const rectBefore = before.primitives.find(
        (item) => item.id === TRANSFORM_IDS.tiltedRect,
      )!;
      const rectAfter = resizedSingle.primitives.find(
        (item) => item.id === TRANSFORM_IDS.tiltedRect,
      )!;
      const parts = decomposeMatrix(rectAfter.matrix!);
      expect(parts.angle, 'угол после локального resize').toBeCloseTo(30, 0);
      expect(parts.skewX, 'наклон после локального resize').toBeCloseTo(0, 0);
      expect(parts.scaleX, 'локальный масштаб X').toBeGreaterThan(1.08);
      expect(parts.scaleY, 'локальный масштаб Y').toBeGreaterThan(1.15);
      // Локальная геометрия не переписана — масштаб ушёл в матрицу.
      const { matrix: _newMatrix, ...newLocal } = rectAfter;
      const { matrix: _oldMatrix, ...oldLocal } = rectBefore;
      expect(newLocal, 'локальная форма не переписана').toEqual(oldLocal);
      expect(
        resizedSingle.primitives.find(
          (item) => item.id === TRANSFORM_IDS.identityRect,
        )?.matrix,
        'identity-контроль не затронут',
      ).toBeUndefined();
      expectNonTransformablesUnchanged(before, resizedSingle);
    },
  );

  test(
    'desktop: ТВ flat/skew/диорама с трансформированной сценой и токенами',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId, showcaseId } = await seedTransformScenes(page, context);
      await openTransformDisplay(page, context, partyId, showcaseId, {
        tv: true,
      });

      const screen = page.getByTestId('display-screen');
      await expect(screen).toContainText('Transform showcase');
      await expect(page.getByTestId('display-view-group')).toBeVisible();
      // По умолчанию на ТВ — диорама; переключаемся на плоскую карту.
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      await page.getByTestId('display-view-flat').click();
      await expectDisplayTransformScene(page, 'flat');
      await expectNoRawI18nKeys(page, 'ТВ flat с трансформацией (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ flat: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-tv-flat-en.png');

      await page.getByTestId('display-view-skew').click();
      await expectDisplayTransformScene(page, 'skew');
      await expectNoRawI18nKeys(page, 'ТВ skew с трансформацией (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ skew: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-tv-skew-en.png');

      await page.getByTestId('display-view-diorama').click();
      await expectDisplayTransformScene(page, 'diorama');
      await expectNoRawI18nKeys(page, 'ТВ диорама с трансформацией (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'ТВ диорама: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-tv-diorama-en.png');
    },
  );

  test(
    'phone: просмотрщик «Transform result» — read-only, без ручек и полей',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const { partyId, resultId } = await seedTransformScenes(page, context);
      await openTransformViewer(page, partyId, resultId);

      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      await expect(viewer).toContainText('Transform result');
      await expectTransformCanvas(page, {
        readOnly: true,
        groupMatrix: TRANSFORM_RESULT_MATRICES.group,
      });
      // Read-only просмотр: ни ручек, ни рамки, ни панели «Трансформация».
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      await expect(page.getByTestId('scene-rotate-handle')).toHaveCount(0);
      await expect(page.getByTestId('scene-transform-overlay')).toHaveCount(0);
      await expect(page.getByTestId('scene-transform-panel')).toHaveCount(0);
      await expect(page.getByTestId('scene-editor-overlay')).toHaveCount(0);
      await expectTokenLabelsReadable(page);
      await expectSceneLabelsInsideCanvas(page, [
        'Tilted deck',
        'Skewed pool',
        'Crescent hazard',
        'Gallery group',
        'Identity control',
        'Cubic + arc',
      ]);
      await expectNoRawI18nKeys(page, 'просмотр результата трансформации (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр результата (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-mobile-en.png', {
        maskAvatar: false,
      });
    },
  );

  test(
    'phone: экран стола с «Transform result» — токены и HP без обрезки',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const { partyId, resultId } = await seedTransformScenes(page, context);
      await openTransformDisplay(page, context, partyId, resultId);

      // На телефоне экран стола плоский, группы видов нет.
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);
      await expectDisplayTransformScene(page, 'flat');

      // UI-9: на 412 имя сцены — на своей строке и целиком, а не «Transf…».
      const title = page.getByTestId('display-scene-title');
      await expect(title).toBeVisible();
      await expect(title).toHaveText('Transform result');
      const titleMetrics = await title.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        whiteSpace: getComputedStyle(element).whiteSpace,
      }));
      expect(
        titleMetrics.scrollWidth,
        'UI-9: имя сцены не обрезано по ширине',
      ).toBeLessThanOrEqual(titleMetrics.clientWidth + 1);
      expect(
        titleMetrics.scrollHeight,
        'UI-9: имя сцены не обрезано по высоте',
      ).toBeLessThanOrEqual(titleMetrics.clientHeight + 1);
      expect(
        titleMetrics.whiteSpace,
        'UI-9: имя сцены переносится, а не режется',
      ).not.toBe('nowrap');
      const screenBox = await page.getByTestId('display-screen').boundingBox();
      const titleBox = await title.boundingBox();
      expect(
        screenBox && titleBox,
        'UI-9: геометрия экрана и заголовка',
      ).toBeTruthy();
      expect(
        titleBox!.width,
        'UI-9: блок сцены занимает отдельную строку',
      ).toBeGreaterThanOrEqual(screenBox!.width - 2 * 24 - 2);

      // UI-12: легенда и подпись сетки под картой, а не оверлеем поверх неё;
      // подписи токенов не перекрыты.
      const mapBox = await page.getByTestId('display-scene').boundingBox();
      const legend = page.getByTestId('display-legend-inline');
      await expect(page.getByTestId('display-legend-overlay')).toBeHidden();
      await expect(legend).toBeVisible();
      await expect(legend).toContainText('5 ft grid');
      const legendBox = await legend.boundingBox();
      expect(
        mapBox && legendBox,
        'UI-12: геометрия карты и легенды',
      ).toBeTruthy();
      expect(legendBox!.y, 'UI-12: легенда ниже карты').toBeGreaterThanOrEqual(
        mapBox!.y + mapBox!.height - 1,
      );
      const labels = page.getByTestId('token-label');
      const labelCount = await labels.count();
      expect(labelCount, 'на карте есть подписи токенов').toBeGreaterThan(0);
      for (let index = 0; index < labelCount; index += 1) {
        const labelBox = await labels.nth(index).boundingBox();
        expect(labelBox, `подпись токена #${index}`).not.toBeNull();
        expect(
          rectsOverlap(legendBox!, labelBox!),
          `UI-12: подпись токена #${index} не перекрыта легендой`,
        ).toBe(false);
      }

      // UI-13: футер на 412 не вылезает вбок: подсказка переносится, а
      // скроллер экрана не шире окна.
      const screen = page.getByTestId('display-screen');
      const footer = screen.locator('footer');
      await expect(footer).toBeVisible();
      const screenOverflow = await screen.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      expect(
        screenOverflow,
        'UI-13: скроллер экрана не шире окна',
      ).toBeLessThanOrEqual(1);
      const footerBox = await footer.boundingBox();
      expect(footerBox, 'UI-13: футер имеет геометрию').not.toBeNull();
      for (const [label, element] of [
        [
          'автообновление',
          footer.locator('span').filter({ hasText: /auto-refresh/ }),
        ],
        [
          'подсказка',
          footer
            .locator('span')
            .filter({ hasText: /Only visible tokens are shown/ }),
        ],
      ] as const) {
        await expect(element, `${label} футера видна`).toBeVisible();
        const box = await element.boundingBox();
        expect(box, `UI-13: ${label} имеет геометрию`).not.toBeNull();
        expect(
          box!.x + box!.width,
          `UI-13: ${label} не обрезана справа`,
        ).toBeLessThanOrEqual(footerBox!.x + footerBox!.width - 24 + 1);
      }

      await expectNoRawI18nKeys(page, 'экран стола (телефон, en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран стола (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-transform-tv-mobile-en.png');
    },
  );
});

/** Матрицы группы после Apply совпадают с выводом движка (фикстура result). */
function expectGroupResultMatrices(
  scene: Awaited<ReturnType<typeof readTransformScene>>,
): void {
  for (const id of [
    TRANSFORM_IDS.groupRect,
    TRANSFORM_IDS.groupArc,
    TRANSFORM_IDS.groupLabel,
  ]) {
    expectMatrixClose(
      scene.primitives.find((item) => item.id === id)?.matrix,
      TRANSFORM_RESULT_MATRICES.group,
      `матрица ${id}`,
    );
  }
}

function expectMatrixClose(
  actual: readonly number[] | undefined,
  expected: readonly number[],
  label: string,
): void {
  expect(actual, `${label}: записана`).toBeDefined();
  expect(actual, `${label}: длина`).toHaveLength(6);
  for (let index = 0; index < 6; index += 1) {
    expect(
      Math.abs(actual![index] - expected[index]),
      `${label}[${index}]`,
    ).toBeLessThanOrEqual(1e-5);
  }
}
