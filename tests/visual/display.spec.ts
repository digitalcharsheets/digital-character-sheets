import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  BRIDGE_EXPECTED,
  BRIDGE_TOKEN_IDS,
} from '../support/visual-seed-scenes';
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
 * Сцена «Bridge over the canyon» и дисплейная ссылка посеяны global-setup
 * отдельным аккаунтом `visual-display`, поэтому снимок показывает настоящий
 * публичный payload: мост через каньон с рекой и башнями, карточку игрока,
 * видимых врагов с HP и инициативу; скрытый шаман не попадает ни в диораму,
 * ни в карточки, ни в инициативу.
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
    'ТВ 1920×1080: диорама, скос, плоская карта, три темы и RU',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await openTv(page, context);

      // На ТВ по умолчанию диорама; плоская карта — fallback по кнопке.
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      await expect(page.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'diorama',
      );
      await expect(page.getByTestId('display-scene')).toHaveCount(0);
      // В шапке видны и игра, и редакция; конкретное имя игры — в эталоне.
      await expect(page.getByTestId('display-screen')).toContainText('Edition');
      await expect(page.getByTestId('display-party-card')).toHaveCount(1);
      // Шесть видимых токенов; скрытый шаман не должен появиться ни в DOM,
      // ни в подписях диорамы.
      await expect(page.getByTestId('diorama-token')).toHaveCount(
        BRIDGE_EXPECTED.visibleTokenLabels.length,
      );
      await expect(page.getByTestId('diorama-token-hp-ring')).toHaveCount(
        BRIDGE_EXPECTED.hpRingCount,
      );
      // Кольцо активного хода не теряется под HP-ободком: оно внутри него.
      const diorama = page.getByTestId('diorama-svg');
      await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
      const dioramaMarkup = await diorama.innerHTML();
      expect(dioramaMarkup).not.toContain(BRIDGE_EXPECTED.hiddenTokenLabel);
      // Подписи токенов и зон на месте; скрытого шамана нет и среди них.
      await expect(page.getByTestId('diorama-token-label')).toHaveCount(
        BRIDGE_EXPECTED.visibleTokenLabels.length,
      );
      const dioramaText = await diorama.textContent();
      for (const text of BRIDGE_EXPECTED.zoneTexts) {
        expect(dioramaText, `подпись зоны «${text}»`).toContain(text);
      }
      // D18: имя токена читается на ТВ — не меньше 12 px по факту отрисовки.
      const label = page
        .getByTestId('diorama-token-label')
        .filter({ hasText: 'Mira Voss' });
      const labelBox = await label.boundingBox();
      expect(labelBox?.height ?? 0).toBeGreaterThanOrEqual(12);
      // На сцене: пять видимых NPC/врагов; скрытый шаман отсутствует.
      await expect(page.getByTestId('display-stage-card')).toHaveCount(
        BRIDGE_EXPECTED.stageCardLabels.length,
      );
      for (const [tokenLabel, hp] of Object.entries(BRIDGE_EXPECTED.manualHp)) {
        await expect(
          page
            .getByTestId('display-stage-card')
            .filter({ hasText: tokenLabel }),
          `карточка «${tokenLabel}» с ручными HP`,
        ).toContainText(hp);
      }
      const initiative = page.getByTestId('display-initiative');
      await expect(initiative).toContainText(`Round ${BRIDGE_EXPECTED.round}`);
      await expect(initiative.locator('li')).toHaveCount(
        BRIDGE_EXPECTED.initiativeCount,
      );
      await expect(initiative).not.toContainText(
        BRIDGE_EXPECTED.hiddenTokenLabel,
      );
      await expect(page.getByTestId('display-screen')).toContainText(
        `Turn: ${BRIDGE_EXPECTED.turnLabel}`,
      );
      await expect(page.getByTestId('display-screen')).not.toContainText(
        BRIDGE_EXPECTED.hiddenTokenLabel,
      );
      await expectNoRawI18nKeys(page, 'экран игроков (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран игроков: axe serious/critical',
      ).toEqual([]);

      // Три представления: плоская карта (fallback), скос и диорама.
      const viewGroup = page.getByTestId('display-view-group');
      await expect(viewGroup).toBeVisible();
      await expect(page.getByTestId('display-view-diorama')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('display-view-flat').click();
      await expect(page.getByTestId('display-scene')).toBeVisible();
      await expect(page.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'flat',
      );
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      await expect(page.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'flat',
      );
      const flat = page.getByTestId('display-scene');
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        BRIDGE_EXPECTED.visibleTokenLabels.length,
      );
      await expect(
        flat.locator(`[data-token-id="${BRIDGE_TOKEN_IDS.shaman}"]`),
        'скрытый шаман не попал в плоскую карту',
      ).toHaveCount(0);
      await expect(
        flat.locator('[data-testid="token-hidden-marker"]'),
        'на ТВ нет маркера скрытого токена',
      ).toHaveCount(0);
      const flatText = await flat.textContent();
      for (const text of BRIDGE_EXPECTED.zoneTexts) {
        expect(flatText, `flat: подпись зоны «${text}»`).toContain(text);
      }
      await screenshotPage(page, 'display-tv-flat-dark-en.png');

      await page.getByTestId('display-view-skew').click();
      await expect(page.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'skew',
      );
      await expect(page.getByTestId('diorama-svg')).toHaveCount(0);
      await expect(page.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'skew',
      );
      await expect(flat.locator('[data-token-id]')).toHaveCount(
        BRIDGE_EXPECTED.visibleTokenLabels.length,
      );
      await expect(
        flat.locator(`[data-token-id="${BRIDGE_TOKEN_IDS.shaman}"]`),
        'скрытый шаман не попал в скос',
      ).toHaveCount(0);
      await expect(
        flat.locator('[data-testid="token-hidden-marker"]'),
      ).toHaveCount(0);
      await screenshotPage(page, 'display-tv-skew-dark-en.png');

      await page.getByTestId('display-view-diorama').click();
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      await expect(page.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'diorama',
      );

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
      await expect(page.getByTestId('display-screen')).toContainText(
        `Раунд ${BRIDGE_EXPECTED.round}`,
      );
      await expect(page.getByTestId('display-screen')).not.toContainText(
        BRIDGE_EXPECTED.hiddenTokenLabel,
      );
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

      // Планшет остаётся плоским (D12), группы видов нет.
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);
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
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);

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
    'ТВ: 304-опрос не ломает диораму и не меняет кадр',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');
      let polls = 0;
      await page.route('**/api/display/**', async (route) => {
        polls += 1;
        await route.fulfill({
          status: 304,
          headers: { etag: '"poll-test"' },
        });
      });
      await page.setViewportSize({ width: 1920, height: 1080 });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${display!.token}`);
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      const before = await page.getByTestId('diorama-svg').innerHTML();
      await expect
        .poll(() => polls, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(2);
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      await expect(page.getByTestId('display-screen')).toHaveAttribute(
        'data-map-view',
        'diorama',
      );
      await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
      expect(await page.getByTestId('diorama-svg').innerHTML()).toBe(before);
      await expectNoRawI18nKeys(page, 'экран игроков после 304 (en)');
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
      // Переключатель рентген-режима — такая же кнопка 32×32, как язык и
      // полный экран; на ТВ он есть рядом с группой видов.
      const occlusion = page.getByTestId('display-occlusion-toggle');
      for (const control of [language, fullscreen, occlusion]) {
        const box = await control.boundingBox();
        expect(box?.height, 'высота кнопки').toBe(32);
        expect(box?.width, 'ширина кнопки').toBe(32);
      }

      // Группы тем и видов — та же внешняя высота 32; внутренние кнопки 28.
      for (const name of ['Screen theme', 'Screen view']) {
        const group = page.getByRole('group', { name });
        expect((await group.boundingBox())?.height, name).toBe(32);
        const buttons = await group.getByRole('button').all();
        expect(buttons.length, name).toBe(3);
        for (const button of buttons) {
          expect((await button.boundingBox())?.height, name).toBe(28);
        }
      }
    },
  );
});
