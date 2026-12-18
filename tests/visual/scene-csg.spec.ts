import { expect, test } from '@playwright/test';

import { CSG_RESULT_PATCH } from '../support/visual-scene-csg';
import { blockingViolations } from './axe';
import {
  applyBooleanSubtract,
  expectBooleanPreviews,
  expectBooleanResultOnCanvas,
  openBooleanEditor,
  seedBooleanScene,
  selectBooleanOperands,
} from './csg-helpers';
import { openScratchScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * ─── LANDMARK: CSG VISUAL SCENARIO ────────────────────────────────────────
 * Точный Merge/Subtract (D74b) в редакторе: выбор rectangle + ellipse +
 * circle → превью Merge (rect + дуга эллипса) и Subtract (дуговой вырез +
 * круглая дыра) → применение «Вычесть» → результат `path` с настоящими `A`
 * и дырой. Свой временный стол; фикстура PATCH-ится через API.
 *
 * Телефон: редактор read-only, Boolean-панели нет; в просмотрщике — тот же
 * точный результат (фикстура с выводом движка), общие фикстуры не меняются.
 */

test.describe('точные булевы операции', () => {
  test(
    'desktop: превью Merge/Subtract и результат с дугами и дырой',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const { partyId } = await seedBooleanScene(page, context);
      await openBooleanEditor(page, partyId);
      await selectBooleanOperands(page);

      const { subtractD } = await expectBooleanPreviews(page);
      await expectNoRawI18nKeys(page, 'редактор сцены с превью Boolean (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'превью Boolean: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-csg-preview-desktop-en.png', {
        maskAvatar: false,
      });

      await applyBooleanSubtract(page, subtractD);
      await expectNoRawI18nKeys(
        page,
        'редактор сцены с результатом Boolean (en)',
      );
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'результат Boolean: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-csg-result-desktop-en.png', {
        maskAvatar: false,
      });
    },
  );

  test(
    'phone: результат вычитания в просмотрщике, Boolean-панели нет',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const { partyId } = await seedBooleanScene(
        page,
        context,
        CSG_RESULT_PATCH,
      );
      await openScratchScenesTab(page, partyId);
      await page.getByTestId('scene-gallery-open').first().click();
      await expect(page.getByTestId('scene-viewer')).toBeVisible();
      // На телефоне редактор read-only: панели Boolean в просмотре нет.
      await expect(page.getByTestId('boolean-controls')).toHaveCount(0);
      await expectBooleanResultOnCanvas(page);
      await expectNoRawI18nKeys(page, 'просмотр результата Boolean (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр результата Boolean (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-csg-mobile-en.png', {
        maskAvatar: false,
      });
    },
  );
});
