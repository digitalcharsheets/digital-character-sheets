import { expect, test } from '@playwright/test';

import { expectCurvesRendered, seedCurves } from './curves-helpers';
import { openScratchScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * Планшетный кадр сцены «Curves showcase» (проект `tablet`, 1024×768):
 * редактор с дугами, Window-стеной и кубическими путями в двухколоночной
 * раскладке. Снимок ловит отличия ширины 768…1299 px, которые desktop и
 * mobile-эталоны не видят.
 */
test.describe('дуги и кубические пути (планшет)', () => {
  test('tablet: канвас редактора с дугами и кубиками', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedCurves(page, context);
    await openScratchScenesTab(page, partyId);
    await page.getByTestId('scene-gallery-edit').first().click();
    await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
    await expect(page.getByTestId('scene-canvas')).toBeVisible();

    await expectCurvesRendered(page);
    await expectNoRawI18nKeys(page, 'редактор сцены с дугами (планшет)');
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-curves-tablet-en.png', {
      maskAvatar: false,
    });
  });
});
