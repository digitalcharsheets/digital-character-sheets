import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * Read-only экран игроков: ТВ 1920×1080 (три темы и RU) и телефон.
 * Сцена и дисплейная ссылка посеяны global-setup отдельным аккаунтом
 * `visual-display`, поэтому снимок показывает настоящий публичный payload:
 * активную сцену, карточку игрока, видимых врагов и инициативу; скрытый
 * токен и его строка инициативы на экран не попадают.
 */
test.describe('экран игроков', () => {
  test(
    'ТВ 1920×1080: активная сцена, инициатива, три темы и RU',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');

      await page.setViewportSize({ width: 1920, height: 1080 });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${display!.token}`);

      await expect(page.getByTestId('display-screen')).toBeVisible();
      await expect(page.getByTestId('display-scene')).toBeVisible();
      await expect(page.getByTestId('display-party-card')).toHaveCount(1);
      // На сцене: два врага и союзник-НПС; скрытый шаман отсутствует.
      await expect(page.getByTestId('display-stage-card')).toHaveCount(3);
      await expect(page.getByTestId('display-initiative')).toContainText(
        'Round 3',
      );
      await expectNoRawI18nKeys(page, 'экран игроков (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран игроков: axe serious/critical',
      ).toEqual([]);

      await screenshotPage(page, 'display-tv-dark-en.png');

      await page.getByRole('button', { name: 'Light', exact: true }).click();
      await screenshotPage(page, 'display-tv-light-en.png');

      await page
        .getByRole('button', { name: 'Light (Warm)', exact: true })
        .click();
      await screenshotPage(page, 'display-tv-warm-en.png');

      // RU: тёмная тема и русские подписи самого экрана.
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.getByRole('button', { name: 'Screen language' }).click();
      await expect(page.getByTestId('display-screen')).toContainText('Раунд 3');
      await expectNoRawI18nKeys(page, 'экран игроков (ru)');
      await screenshotPage(page, 'display-tv-dark-ru.png');
    },
  );

  test(
    'телефон: экран стола читается',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');

      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${display!.token}`);

      await expect(page.getByTestId('display-screen')).toBeVisible();
      await expect(page.getByTestId('display-scene')).toBeVisible();
      await screenshotPage(page, 'display-tv-mobile-en.png');
    },
  );
});
