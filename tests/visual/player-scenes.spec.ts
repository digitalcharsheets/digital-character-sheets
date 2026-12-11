import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openPlayerScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  screenshotPage,
} from './helpers';

/**
 * Вкладка «Сцены» игрока: только сцены с флагом `visibleToPlayers`, только
 * чтение. Редакторских контролов и дисплейной ссылки здесь быть не должно,
 * а скрытые токены отсутствуют ещё до рендера — их вырезает сервер.
 */
test.describe('сцены игрока', () => {
  test(
    'desktop: read-only карта открытой сцены',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openPlayerScenesTab(page, context, display!.id);
      await expect(page.getByTestId('player-scenes')).toContainText(
        'Bridge over the canyon',
      );
      // Пока ссылка активна, игрок видит кнопку экрана стола.
      await expect(page.getByTestId('player-screen-link')).toBeVisible();
      await expect(page.getByTestId('scene-editor')).toHaveCount(0);
      await expect(page.getByTestId('display-link-box')).toHaveCount(0);
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'сцены игрока (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'сцены игрока: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'player-scenes-desktop-en.png');
    },
  );
});
