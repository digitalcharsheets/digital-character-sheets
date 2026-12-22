import { expect, test } from '@playwright/test';

import { G5_GRID, G5_IDS } from '../support/scene-g5-fixtures';
import {
  expectPanelOpenToolbarUsable,
  openSceneEditorFromGallery,
  openScratchScenesTab,
  sceneWorldToClient,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clickLayerRow,
  G5_INITIAL_LAYER_KEYS,
  layerGroup,
  layerRow,
  openEditorTab,
  seedG5Party,
} from './scene-g5-helpers';

/**
 * Панель слоёв на планшете (проект `tablet`, 1024×768): инспектор — вторая
 * колонка 340 px (тулбар остаётся доступен); вкладка «Слои» показывает тот же
 * список, выбор строки синхронизируется с канвасом, а Esc сначала закрывает
 * панель, затем снимает выделение. Эталон `scene-layers-tablet-en.png`
 * обновляется отдельным коммитом.
 */
const groupKey = `grp:${G5_IDS.group}`;
const floorKey = `sp:${G5_IDS.floor}`;

test.describe('панель слоёв сцены (планшет)', () => {
  test('tablet: выезжающая панель, вкладка «Слои», выбор и Esc', async ({
    page,
    context,
  }) => {
    const { partyId } = await seedG5Party(page, context);
    await openScratchScenesTab(page, partyId);
    await openSceneEditorFromGallery(page, 'Layers workshop');

    const toggle = page.getByTestId('scene-editor-properties-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = page.getByTestId('scene-properties-panel');
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(340);
    await expectPanelOpenToolbarUsable(page);

    await openEditorTab(page, 'Layers');
    await expect(page.getByTestId('scene-layers-panel')).toBeVisible();
    await expect(page.getByTestId('scene-layers-objects-count')).toHaveText(
      '5/300',
    );
    await expect
      .poll(() =>
        page
          .locator('[data-layer-key]')
          .evaluateAll((elements) =>
            elements.map((element) => element.getAttribute('data-layer-key')),
          ),
      )
      .toEqual(G5_INITIAL_LAYER_KEYS);
    await expectNoRawI18nKeys(page, 'слои на планшете (en)');
    await expectNoHorizontalOverflow(page);

    // Выбор группы в панели виден на канвасе; кадр — с выделенной группой.
    await clickLayerRow(page, groupKey);
    await expect(layerGroup(page)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('scene-transform-overlay')).toBeVisible();
    await screenshotPage(page, 'scene-layers-tablet-en.png', {
      maskAvatar: false,
      maxDiffPixelRatio: 0.02,
    });

    // Токен из панели выделяется на канвасе. На планшете Esc сначала
    // закрывает выезжающую панель (верхний слой), выделение переживает это;
    // следующий Esc (панель уже закрыта) снимает выделение, редактор остаётся.
    await clickLayerRow(page, `tk:${G5_IDS.pcToken}`);
    await expect(page.locator('[data-testid="token-selection"]')).toHaveCount(
      1,
    );
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-testid="token-selection"]')).toHaveCount(
      1,
    );
    await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="token-selection"]')).toHaveCount(
      0,
    );
    await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();

    // Клик по полу на канвасе подсвечивает строку в панели после повторного
    // открытия — синхронизация работает в обе стороны и на планшете.
    await toggle.click();
    await expect(panel).toBeVisible();
    await openEditorTab(page, 'Layers');
    const floorPoint = await sceneWorldToClient(page, G5_GRID, { x: 11, y: 7 });
    await page.mouse.click(floorPoint.x, floorPoint.y);
    await expect(layerRow(page, floorKey)).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectNoHorizontalOverflow(page);
  });
});
