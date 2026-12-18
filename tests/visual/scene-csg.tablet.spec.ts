import { expect, test } from '@playwright/test';

import {
  applyBooleanSubtract,
  closeBooleanPanel,
  expectBooleanPreviews,
  expectBooleanResultOnCanvas,
  openBooleanEditor,
  openBooleanPanel,
  seedBooleanScene,
  selectBooleanOperands,
} from './csg-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * Планшетный кадр точных булевых операций (проект `tablet`, 1024×768):
 * панель свойств 340 px открывается поверх канваса, превью Merge/Subtract и
 * кнопки не переполняются, после «Вычесть» результат с дугами и дырой
 * рисуется на полном канвасе.
 */
test.describe('точные булевы операции (планшет)', () => {
  test('tablet: панель 340 px, превью и результат вычитания', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedBooleanScene(page, context);
    await openBooleanEditor(page, partyId);
    await selectBooleanOperands(page);
    await openBooleanPanel(page);

    const panel = page.getByTestId('scene-properties-panel');
    const box = await panel.boundingBox();
    expect(box?.width, 'панель свойств 340 px').toBeCloseTo(340, 0);
    const { subtractD } = await expectBooleanPreviews(page);
    await expectNoRawI18nKeys(
      page,
      'редактор сцены с превью Boolean (планшет)',
    );
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-csg-preview-tablet-en.png', {
      maskAvatar: false,
    });

    await applyBooleanSubtract(page, subtractD);
    await closeBooleanPanel(page);
    await expectBooleanResultOnCanvas(page, subtractD);
    await expectNoRawI18nKeys(
      page,
      'редактор сцены с результатом Boolean (планшет)',
    );
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-csg-result-tablet-en.png', {
      maskAvatar: false,
    });
  });
});
