import { expect, test } from '@playwright/test';

import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import { openApp } from './helpers';

/**
 * ─── LANDMARK: SCENE VIEWER VIEWS (TABLET) ────────────────────────────────
 * На планшете мастер тоже видит переключатель видов в просмотре, а в шапке
 * редактора — «Вести игру» (иконка без подписи, 1024 px): кнопка сохраняет
 * правку и открывает ведение на этой сцене; `?scene=` остаётся в адресе, эфир
 * не меняется.
 */
test.describe('просмотр и ведение (планшет)', () => {
  test('tablet: виды в просмотре и «Вести игру» из редактора', async ({
    page,
    context,
  }) => {
    const scratch = await seedScratchParty(page, context, {
      name: 'Tablet viewer scratch',
      chapters: ['Chapter One'],
      standalone: [
        { name: 'Tablet scene', chapter: 0, grid: { cols: 24, rows: 16 } },
      ],
    });
    const partyId = scratch.partyId;
    await openScratchScenesTab(page, partyId);
    await page
      .getByTestId('scene-gallery-card')
      .filter({ hasText: 'Tablet scene' })
      .getByTestId('scene-gallery-open')
      .click();
    const viewer = page.getByTestId('scene-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.getByTestId('scene-view-switch')).toBeVisible();
    await expect(viewer.getByTestId('scene-viewer-run')).toBeVisible();
    await page.getByTestId('scene-view-skew').click();
    await expect(viewer.getByTestId('display-scene')).toHaveAttribute(
      'data-view',
      'skew',
    );
    await expect(page.getByTestId('scene-viewer-frame')).toHaveAttribute(
      'data-view',
      'skew',
    );
    await page.getByTestId('scene-view-diorama').click();
    await expect(viewer.getByTestId('diorama-svg')).toBeVisible();
    await expect(page.getByTestId('scene-view-xray')).toBeVisible();
    // Возвращаем flat и закрываем просмотр (Escape).
    await page.getByTestId('scene-view-flat').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('scene-viewer')).toHaveCount(0);

    // Редактор: кнопка Run в шапке (без текста на планшете), переход в ведение.
    await page
      .getByTestId('scene-gallery-card')
      .filter({ hasText: 'Tablet scene' })
      .getByTestId('scene-gallery-edit')
      .click();
    const overlay = page.getByTestId('scene-editor-overlay');
    await expect(overlay).toBeVisible();
    const run = overlay.getByTestId('scene-editor-run');
    await expect(run).toBeVisible();
    await expect(run).toHaveAttribute('aria-label', 'Run game: Tablet scene');
    await run.click();
    await expect(page.getByTestId('gm-run')).toBeVisible();
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Tablet scene',
    );
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/tables/${partyId}/gm` &&
        url.searchParams.get('scene') !== null,
    );
    await openApp(page, `/tables/${partyId}/gm`);
    await expect(page.getByTestId('gm-run-scene-name')).toHaveText(
      'Tablet scene',
    );
  });
});
