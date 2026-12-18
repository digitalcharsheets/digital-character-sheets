import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  openLocationOverview,
  openScratchScenesTab,
  seedCryptParty,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * Планшет (1024×768): библиотека и обзор локации — полный редактор, а не
 * read-only телефон. Проверяем двухколоночную раскладку без overflow,
 * выбор сцены кликом и явную кнопку «Показать», доступные действия и
 * расстановку стрелками; эталоны — только планшетные.
 */
test.describe('библиотека и обзор локации (планшет)', () => {
  test('tablet: библиотека, обзор и расстановка сцен', async ({
    page,
    context,
  }) => {
    const scratch = await seedCryptParty(page, context);
    const eastId = scratch.sceneIds['East chamber'];
    await openScratchScenesTab(page, scratch.partyId);

    // Библиотека: глава, локация с двумя превью и одиночная сцена.
    await expect(page.getByTestId('location-card')).toHaveCount(1);
    await expect(page.getByTestId('scene-gallery-card')).toHaveCount(1);
    await expect(page.getByTestId('chapter-create')).toBeVisible();
    await expect(page.getByTestId('location-create-tile')).toBeVisible();
    await expectMapPreviewsReady(page, 2);
    await expectNoRawI18nKeys(page, 'библиотека (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'библиотека (планшет): axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'locations-library-tablet-en.png');

    // Обзор: карта и список рядом, действия полного редактора доступны.
    await openLocationOverview(page, 'Flooded crypt');
    await expectMapPreviewsReady(page, 2);
    await expect(page.getByTestId('location-map')).toHaveAttribute(
      'data-cols',
      '48',
    );
    await expect(page.getByTestId('location-map')).toHaveAttribute(
      'data-rows',
      '32',
    );
    await expect(
      page
        .getByTestId('location-scene-row')
        .locator('[data-preview-state="ready"]'),
    ).toHaveCount(2);
    await expect(page.getByTestId('location-edit-layout')).toBeEnabled();
    await expect(page.getByTestId('location-edit')).toBeEnabled();
    await expect(page.getByTestId('location-add-scene')).toBeEnabled();
    await expect(page.getByTestId('location-new-scene')).toBeEnabled();
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'обзор (планшет): axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'locations-overview-tablet-en.png');

    // Клик по плитке выбирает сцену, но не переключает ТВ; «Показать» в
    // панели выбранной сцены — явная кнопка.
    const eastRow = page
      .getByTestId('location-scene-row')
      .filter({ hasText: 'East chamber' });
    const eastTile = page.locator(
      `[data-testid="location-map-tile"][data-scene-id="${eastId}"]`,
    );
    await eastTile.click();
    await expect(page.getByTestId('location-selected-name')).toHaveText(
      'East chamber',
    );
    await expect(page.getByTestId('overview-on-tv')).toContainText(
      'Live: Hall',
    );
    await page.getByTestId('location-selected-show').click();
    await expect(page.getByTestId('overview-on-tv')).toContainText(
      'Live: East chamber',
    );
    await expect(eastTile).toHaveAttribute('data-active', 'true');
    await expect(eastRow).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('location-selected-show')).toHaveCount(0);
    await expect(page.getByTestId('location-selected-scene')).toHaveAttribute(
      'data-active',
      'true',
    );

    // Расстановка стрелками: сцена вправо на клетку, без наложений.
    await page.getByTestId('location-edit-layout').click();
    await expect(page.getByTestId('location-layout-hint')).toBeVisible();
    await eastTile.focus();
    await page.keyboard.press('ArrowRight');
    await expect(eastRow.getByTestId('location-scene-x')).toHaveValue('17');
    await expect(page.getByTestId('layout-error')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await screenshotPage(page, 'locations-overview-layout-tablet-en.png');

    await page.getByTestId('location-edit-layout').click();
    await expect(eastRow.getByTestId('location-scene-position')).toHaveText(
      'x 17 · y 0',
    );
    await page.getByTestId('location-back').click();
    await expect(page.getByTestId('scenes-library')).toBeVisible();
    await expect(page.getByTestId('location-open-button')).toBeFocused();
  });
});
