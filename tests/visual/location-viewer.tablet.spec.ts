import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openScenesLauncherTab } from './editor-helpers';
import { expectNoHorizontalOverflow, getDisplayParty } from './helpers';

/**
 * Планшет (1024×768): полноэкранный просмотр локации — тот же общий каркас
 * `ViewerShell` и композитная карта, что на десктопе, вписанные в экран.
 * Эталон не снимается — проверяются геометрия, зум/панорама, клик по области
 * сцены и возврат фокуса.
 */
test.describe('просмотр локации (планшет)', () => {
  test('tablet: композит вписан в экран, зум/пан и Esc работают', async ({
    page,
    context,
  }) => {
    const display = getDisplayParty();
    test.skip(!display, 'нет демо-стола (нужен data-dir)');
    await openScenesLauncherTab(page, context, display!.id);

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

    const frame = viewer.getByTestId('location-viewer-frame');
    const canvas = viewer.getByTestId('scene-canvas');
    await expect(frame).toBeVisible();
    await expect(canvas).toBeVisible();
    // Переходы — маркеры, без ручек перетаскивания.
    await expect(viewer.getByTestId('scene-portal-marker')).toHaveCount(6);

    const box = await frame.boundingBox();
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

    // Зум и «Вписать» — общий футер просмотра.
    await viewer.getByLabel('Zoom in').click();
    await expect(canvas).toHaveAttribute('data-zoom', '1.25');
    await expect(canvas).toHaveAttribute('data-pan', '0,0');

    // Панорама тянется с карты: drag не открывает SceneViewer.
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box!.x + box!.width / 2 + 50,
      box!.y + box!.height / 2 + 25,
      { steps: 8 },
    );
    await page.mouse.up();
    await expect(canvas).toHaveAttribute('data-zoom', '1.25');
    await expect(canvas).not.toHaveAttribute('data-pan', '0,0');
    await expect(page.getByTestId('scene-viewer')).toHaveCount(0);

    await viewer.getByRole('button', { name: 'Fit to view' }).click();
    await expect(canvas).toHaveAttribute('data-zoom', '1');
    await expect(canvas).toHaveAttribute('data-pan', '0,0');

    // Короткий клик по области сцены Hall открывает SceneViewer поверх.
    await page.mouse.click(
      box!.x + box!.width * 0.25,
      box!.y + box!.height * 0.3,
    );
    const sceneViewer = page.getByTestId('scene-viewer');
    await expect(sceneViewer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sceneViewer).toHaveCount(0);
    await expect(viewer).toBeVisible();
    await expect(frame).toBeFocused();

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
