import { expect, test } from '@playwright/test';

import { openScratchScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  closeEditor,
  listPartyScenes,
  openCreateDialog,
  seedG5Party,
  seedUserTemplateInBrowser,
  submitCreateDialog,
  userTemplateTile,
} from './scene-g5-helpers';

/**
 * Шаблоны на планшете (проект `tablet`, 1024×768): диалог создания с
 * встроенными пресетами и пользовательским шаблоном устройства помещается в
 * кадр, «Комната» создаёт сцену с содержимым пресета. Эталон
 * `scene-templates-tablet-en.png` обновляется отдельным коммитом.
 */
test.describe('шаблоны сцены (планшет)', () => {
  test('tablet: диалог с шаблонами и создание из «Комнаты»', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedG5Party(page, context);
    await seedUserTemplateInBrowser(page, partyId);
    await openScratchScenesTab(page, partyId);
    await openCreateDialog(page, 'library');
    await expect(page.getByTestId('scene-template-empty')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('scene-template-room')).toBeVisible();
    await expect(page.getByTestId('scene-template-camp')).toBeVisible();
    await expect(userTemplateTile(page)).toContainText('Saved hall');
    await expect(userTemplateTile(page)).toContainText('On this device');
    await expectNoRawI18nKeys(page, 'шаблоны на планшете (en)');
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'scene-templates-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });

    await page.getByTestId('scene-template-room').click();
    await submitCreateDialog(page, 'Room from tablet');
    const list = await listPartyScenes(page, partyId);
    expect(
      list.scenes.find((item) => item.name === 'Room from tablet'),
    ).toMatchObject({
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      texture: 'soft',
    });
    await closeEditor(page);
    await openScratchScenesTab(page, partyId);
    await expect(
      page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Room from tablet' }),
    ).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
  });
});
