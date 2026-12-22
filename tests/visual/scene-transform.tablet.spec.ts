import { expect, test } from '@playwright/test';

import {
  TRANSFORM_GROUP_FRAMES,
  TRANSFORM_GROUP_ID,
  TRANSFORM_IDS,
  TRANSFORM_RESULT_MATRICES,
} from '../support/scene-transform';
import { blockingViolations } from './axe';
import { expectPanelOpenToolbarUsable } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  applyTransform,
  closeTransformPanel,
  expectFrameGeometry,
  expectFrameWorldBounds,
  expectNonTransformablesUnchanged,
  expectResetControl,
  expectSceneLabelsInsideCanvas,
  expectTokenLabelsReadable,
  expectTransformCanvas,
  expectTransformFields,
  expectTransformHandles,
  expectTransformPanelFits,
  openTransformEditor,
  openTransformPanel,
  primitiveMatrix,
  readTransformScene,
  saveTransformScene,
  seedTransformScenes,
  selectTransformGroup,
} from './transform-helpers';

/**
 * Планшетный кадр аффинной трансформации (проект `tablet`, 1024×768):
 * панель свойств — вторая колонка 340 px (тулбар остаётся доступен), полная
 * группа выбрана — мировая рамка, 4 ручки, rotate и поля «Трансформации» не
 * переполняются; числовая команда (Angle 15, Scale X 110) применяется и
 * сохраняется, затем канвас без панели показывает трансформированный мир
 * целиком.
 */
test.describe('аффинная трансформация сцены (планшет)', () => {
  test('tablet: панель 340 px, ручки группы и применение «Трансформации»', async ({
    page,
    context,
  }) => {
    const { partyId, showcaseId } = await seedTransformScenes(page, context);
    const before = await readTransformScene(page, partyId, showcaseId);
    await openTransformEditor(page, partyId);
    await expectTransformCanvas(page);

    await selectTransformGroup(page);
    await expectTransformHandles(page, 'group');
    await expectFrameGeometry(page, 'axis-aligned');
    await expectFrameWorldBounds(page, TRANSFORM_GROUP_FRAMES.showcase);

    // Свойства на планшете закрыты до выбора; открываем панель 340 px второй
    // колонкой. Поля группы нейтральны, «Сбросить» у группы нет.
    await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
    await openTransformPanel(page);
    await expectPanelOpenToolbarUsable(page);
    await expectTransformPanelFits(page);
    await expectTransformFields(page, {
      angle: 0,
      scaleX: 100,
      scaleY: 100,
      skewX: 0,
    });
    await expectResetControl(page, 'absent');
    await expect(page.getByTestId('scene-transform-panel')).toContainText(
      'Group transform is relative',
    );
    await expectTokenLabelsReadable(page);
    await expectSceneLabelsInsideCanvas(page, [
      'Tilted deck',
      'Skewed pool',
      'Gallery group',
      'Identity control',
    ]);
    await expectNoRawI18nKeys(page, 'редактор с группой (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, группа выбрана: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-transform-group-tablet-en.png', {
      maskAvatar: false,
    });

    // Применяем числовую команду группы: поля возвращаются в нейтраль,
    // рамка становится мировым AABB результата, панель не переполняется.
    await applyTransform(page, { angle: 15, scaleX: 110 });
    await expectTransformHandles(page, 'group');
    await expectFrameGeometry(page, 'axis-aligned');
    await expectFrameWorldBounds(page, TRANSFORM_GROUP_FRAMES.result);
    await expectTransformFields(page, {
      angle: 0,
      scaleX: 100,
      scaleY: 100,
      skewX: 0,
    });
    await expectTransformPanelFits(page);
    await expectNoRawI18nKeys(page, 'группа применена (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, группа применена: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-transform-applied-tablet-en.png', {
      maskAvatar: false,
    });

    await saveTransformScene(page);
    const applied = await readTransformScene(page, partyId, showcaseId);
    for (const id of [
      TRANSFORM_IDS.groupRect,
      TRANSFORM_IDS.groupArc,
      TRANSFORM_IDS.groupLabel,
    ]) {
      const actual = primitiveMatrix(applied, id);
      expect(actual, `матрица ${id} записана`).toBeDefined();
      for (let index = 0; index < 6; index += 1) {
        expect(
          Math.abs(actual![index] - TRANSFORM_RESULT_MATRICES.group[index]),
          `матрица ${id}[${index}]`,
        ).toBeLessThanOrEqual(1e-5);
      }
      expect(
        applied.primitives.find((item) => item.id === id)?.groupId,
        `groupId ${id}`,
      ).toBe(TRANSFORM_GROUP_ID);
    }
    expectNonTransformablesUnchanged(before, applied);

    // Закрываем панель: трансформированный мир виден на всей ширине канваса.
    await closeTransformPanel(page);
    await expectTransformHandles(page, 'group');
    await expectFrameGeometry(page, 'axis-aligned');
    await expectNoRawI18nKeys(page, 'канвас после применения (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, канвас без панели: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-transform-applied-canvas-tablet-en.png', {
      maskAvatar: false,
    });
  });
});
