import { expect, test } from '@playwright/test';

import { openSceneEditorTab } from './editor-helpers';
import { getDisplayParty, screenshotPage } from './helpers';

/**
 * Планшетный кадр редактора (проект `tablet`, 1024×768): сетка 768…1299 px,
 * где редактор раскладывается в две колонки, а инспектор уходит под канвас.
 */
test.describe('редактор сцен (планшет)', () => {
  test('tablet: список и канвас без инспектора сбоку', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

    await openSceneEditorTab(page, context, display!.id);
    await screenshotPage(page, 'scene-editor-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });
    // На планшете свойства — выезжающая панель, а не постоянная колонка.
    await page.getByTestId('scene-editor-properties-toggle').click();
    await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
    await screenshotPage(page, 'scene-editor-tablet-panel-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });
  });
});
