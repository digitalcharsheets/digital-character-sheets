import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openScenesTab } from './editor-helpers';
import { expectNoHorizontalOverflow, getDisplayParty } from './helpers';

/**
 * Планшет (1024×768): полноэкранный просмотр локации — та же карта, что на
 * десктопе, но вписанная в экран по ширине/высоте: шапка, отступы и
 * соотношение 48:32 не должны выталкивать карту за вьюпорт. Эталон не
 * снимается — проверяется геометрия и поведение (зум, Esc, возврат фокуса).
 */
test.describe('просмотр локации (планшет)', () => {
  test('tablet: карта вписана в экран, зум и Esc работают', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет демо-стола (нужен data-dir)');
    await openScenesTab(page, context, display!.id);

    const card = page
      .getByTestId('location-card')
      .filter({ hasText: 'Flooded crypt' })
      .first();
    const preview = card.getByTestId('location-preview');
    await expect(preview).toBeVisible();
    await preview.click();
    const viewer = page.getByTestId('location-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
      'Flooded crypt',
    );

    const map = viewer.getByTestId('location-map');
    await expect(map).toHaveAttribute('data-cols', '48');
    await expect(map.getByTestId('location-map-tile')).toHaveCount(3);
    // Переходы локации в просмотрщике только для чтения: 6 стрелок, ручек нет.
    await expect(map.getByTestId('location-portal-link')).toHaveCount(6);
    await expect(map.getByTestId('location-portal-handle')).toHaveCount(0);
    const box = await map.boundingBox();
    expect(box, 'карта просмотра видна').not.toBeNull();
    const viewport = page.viewportSize();
    expect(viewport, 'размер вьюпорта планшета').not.toBeNull();
    const headerBottom = await viewer
      .locator('header')
      .evaluate((element) => element.getBoundingClientRect().bottom);
    expect(box!.y, 'карта начинается под шапкой').toBeGreaterThanOrEqual(
      headerBottom,
    );
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 0.5);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 0.5);
    expect(box!.width / box!.height).toBeCloseTo(48 / 32, 2);

    // Зум и «вписать» — те же контролы LocationMap, что в обзоре.
    await map.getByTestId('location-map-zoom-in').click();
    await expect(map).toHaveAttribute('data-zoom', '1.25');
    await expect(map).toHaveAttribute('data-pan', '0.00,0.00');

    // Панорама тянется с плитки сцены: drag не открывает SceneViewer,
    // короткий клик по плитке — открывает.
    const tile = viewer.getByRole('button', {
      name: /^Scene “Hall of the drowned” at 0,0$/,
    });
    const tileBox = await tile.boundingBox();
    expect(tileBox, 'плитка сцены видна').not.toBeNull();
    await page.mouse.move(
      tileBox!.x + tileBox!.width / 2,
      tileBox!.y + tileBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      tileBox!.x + tileBox!.width / 2 + 50,
      tileBox!.y + tileBox!.height / 2 + 25,
      { steps: 8 },
    );
    await page.mouse.up();
    await expect(map).toHaveAttribute('data-zoom', '1.25');
    await expect(map).not.toHaveAttribute('data-pan', '0.00,0.00');
    await expect(page.getByTestId('scene-viewer')).toHaveCount(0);

    await tile.click();
    const sceneViewer = page.getByTestId('scene-viewer');
    await expect(sceneViewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sceneViewer).toHaveCount(0);
    await expect(viewer).toBeVisible();

    await map.getByTestId('location-map-zoom-out').click();
    await expect(map).toHaveAttribute('data-zoom', '1.00');
    await expect(map).toHaveAttribute('data-pan', '0.00,0.00');

    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'просмотр локации (планшет): axe serious/critical',
    ).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(preview).toBeFocused();
  });
});
