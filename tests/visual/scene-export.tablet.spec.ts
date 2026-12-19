import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import { openEditorTab, seedG5Party } from './scene-g5-helpers';

/**
 * Диалог экспорта на планшете (проект `tablet`, 1024×768): открывается из
 * вкладки «Сцена» выезжающей панели, показывает те же вид/формат и PNG-опции,
 * не даёт горизонтального overflow и закрывается по «Отмене». Эталон
 * `scene-export-tablet-en.png` обновляется отдельным коммитом.
 */
test.describe('экспорт сцены (планшет)', () => {
  test('tablet: диалог из вкладки «Сцена», PNG-опции и отмена', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedG5Party(page, context);
    await openScratchScenesTab(page, partyId);
    await openSceneEditorFromGallery(page, 'Layers workshop');
    await page.getByTestId('scene-editor-properties-toggle').click();
    await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
    await openEditorTab(page, 'Scene');
    await page.getByTestId('scene-export-open').click();
    const dialog = page.getByTestId('scene-export-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Export scene');
    await expect(page.getByTestId('scene-export-view-flat')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoRawI18nKeys(page, 'экспорт на планшете (en)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'диалог экспорта (планшет): axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-export-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });

    await page.getByTestId('scene-export-format-png').click();
    await expect(page.getByTestId('scene-export-scales')).toBeVisible();
    await page.getByTestId('scene-export-scale-1').click();
    await expect(page.getByTestId('scene-export-scale-1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('scene-export-dialog')).toHaveCount(0);
    await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  });
});
