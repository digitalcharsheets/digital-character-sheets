import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { expectCurvesRendered, seedCurves } from './curves-helpers';
import { openScratchScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * ─── LANDMARK: CURVES VISUAL SCENARIO ─────────────────────────────────────
 * Scene v7 (D74a): дуги, разрезанные круг/эллипс, круглая стена с проёмом
 * Window, кубические и смешанные `path`. Свой временный стол: фикстура
 * `Curves showcase` PATCH-ится через API, затем кадр редактора (desktop) и
 * полноэкранный просмотр (mobile). Эталоны проверяют именно отрисовку
 * `arc`/`path` в `SceneSvg`, а не геометрию ножа — она покрыта unit-тестами
 * `scene-knife-*` и `curve-*`.
 */

test.describe('дуги и кубические пути', () => {
  test(
    'desktop: круг, эллипс, Window и кубики в редакторе',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedCurves(page, context);
      await openScratchScenesTab(page, partyId);
      await page.getByTestId('scene-gallery-edit').first().click();
      await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();

      await expectCurvesRendered(page);
      await expectNoRawI18nKeys(page, 'редактор сцены с дугами (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор сцены с дугами: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-curves-desktop-en.png', {
        maskAvatar: false,
      });
    },
  );

  test(
    'phone: просмотр сцены с дугами и кубиками',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const { partyId } = await seedCurves(page, context);
      await openScratchScenesTab(page, partyId);
      await page.getByTestId('scene-gallery-open').first().click();
      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      await expectCurvesRendered(page);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр сцены с дугами (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-curves-mobile-en.png', {
        maskAvatar: false,
      });
    },
  );
});
