import { expect, test, type BrowserContext, type Page } from '@playwright/test';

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
  /**
   * Общий вход в ТВ-кадр: две проверки делят один и тот же setup (1920×1080,
   * английский, тёмная тема), поэтому повторяли бы его четыре строки.
   */
  async function openTv(page: Page, context: BrowserContext) {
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
    return display!;
  }

  test(
    'ТВ 1920×1080: активная сцена, инициатива, три темы и RU',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await openTv(page, context);

      await expect(page.getByTestId('display-scene')).toBeVisible();
      // В шапке видны и игра, и редакция; конкретное имя игры — в эталоне.
      await expect(page.getByTestId('display-screen')).toContainText('Edition');
      await expect(page.getByTestId('display-party-card')).toHaveCount(1);
      // HP на карте — кольцо вокруг токена, а не полоска под ним.
      expect(await page.getByTestId('token-hp-ring').count()).toBeGreaterThan(
        0,
      );
      // Кольцо активного хода не теряется под HP-ободком: оно внутри него.
      await expect(page.getByTestId('token-turn-ring')).toHaveCount(1);
      // На сцене: два врага и союзник-НПС; скрытый шаман отсутствует.
      await expect(page.getByTestId('display-stage-card')).toHaveCount(3);
      // Harpy B — «несвязанный» токен с ручными виталиями (12/30).
      await expect(
        page.getByTestId('display-stage-card').filter({ hasText: 'Harpy B' }),
      ).toContainText('12/30');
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
    'планшет 810×1080: карта не схлопывается',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');

      await page.setViewportSize({ width: 810, height: 1080 });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${display!.token}`);
      await expect(page.getByTestId('display-screen')).toBeVisible();

      // Регресс: в md-диапазоне (768–1023) `md:aspect-auto` снимал пропорцию
      // карты до включения `lg:h-full`, и она схлопывалась в нулевую высоту.
      const map = page.getByTestId('display-scene');
      await expect(map).toBeVisible();
      const box = await map.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThan(300);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'display-tablet-810-en.png');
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

      // На телефоне экран прокручивается, хотя на ТВ он фиксированный.
      const viewport = page.getByTestId('display-screen');
      const metrics = await viewport.evaluate((element) => ({
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
      await viewport.evaluate((element) => {
        element.scrollTop = 240;
      });
      expect(
        await viewport.evaluate((element) => element.scrollTop),
      ).toBeGreaterThan(0);
      await viewport.evaluate((element) => {
        element.scrollTop = 0;
      });

      await screenshotPage(page, 'display-tv-mobile-en.png');
    },
  );

  test(
    'ТВ: язык, темы и полный экран выровнены по 32×32',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await openTv(page, context);

      const language = page.getByRole('button', {
        name: 'Screen language',
      });
      const fullscreen = page.getByRole('button', { name: 'Fullscreen' });
      for (const control of [language, fullscreen]) {
        const box = await control.boundingBox();
        expect(box?.height, 'высота кнопки').toBe(32);
        expect(box?.width, 'ширина кнопки').toBe(32);
      }

      // Группа тем — та же внешняя высота; внутренние кнопки 28 px.
      const themeGroup = page.getByRole('group', { name: 'Screen theme' });
      const groupBox = await themeGroup.boundingBox();
      expect(groupBox?.height).toBe(32);
      for (const button of await themeGroup.getByRole('button').all()) {
        expect((await button.boundingBox())?.height).toBe(28);
      }
    },
  );
});
