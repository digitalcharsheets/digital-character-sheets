import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  BRIDGE_EXPECTED,
  BRIDGE_TOKEN_IDS,
} from '../support/visual-seed-scenes';
import { blockingViolations } from './axe';
import { openMotionScratchTv } from './display-motion-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';
import {
  boxesOverlap,
  expectDisplayFooterFits,
  expectDisplayLive,
  requireBox,
  watchDisplayPolls,
} from './layout-helpers';
import { expectTurnRingSeparated } from './token-rings-helpers';

/**
 * Read-only экран игроков: ТВ 1920×1080 (три темы и RU) и телефон.
 * Сцена «Bridge over the canyon» и дисплейная ссылка посеяны global-setup
 * отдельным аккаунтом `visual-display`, поэтому снимок показывает настоящий
 * публичный payload: мост через каньон с рекой и башнями, карточку игрока,
 * видимых врагов с HP и инициативу; скрытый шаман не попадает ни в диораму,
 * ни в карточки, ни в инициативу.
 */

/** Минимальный экранный кегль имени токена на ТВ в 1920-раскладке. */
const TOKEN_LABEL_MIN_PX = 12;

/**
 * Экранный кегль подписи токена: `font-size` в единицах viewBox × длина
 * вертикального вектора глифа в `getScreenCTM()`. В skew подпись наклонена
 * вместе с полом, и её AABB в два с лишним раза выше строки, поэтому
 * `boundingBox().height` там завышает кегль; требование — про читаемый размер букв,
 * а не про прямоугольник.
 */
async function tokenLabelFontPx(label: Locator): Promise<number> {
  return label.evaluate((element) => {
    const text = element as SVGTextElement;
    const fontSize = Number.parseFloat(text.getAttribute('font-size') ?? '0');
    const matrix = text.getScreenCTM();
    if (!matrix || !Number.isFinite(fontSize)) return 0;
    return fontSize * Math.hypot(matrix.c, matrix.d);
  });
}

/**
 * На ТВ 1920 имя токена «Mira Voss» не меньше 12 px во всех трёх видах
 * (диорама, flat, skew). Плотная арена 24×24 остаётся известным пределом
 * читаемости подписей (её кадры проверяет `scene-arena`) и сюда не входит;
 * здесь — Bridge, на которой требование и определено.
 */
async function expectTokenLabelD18(
  page: Page,
  testId: 'diorama-token-label' | 'token-label',
  view: 'diorama' | 'flat' | 'skew',
): Promise<void> {
  const label = page.getByTestId(testId).filter({ hasText: 'Mira Voss' });
  await expect(label, `${view}: подпись токена «Mira Voss»`).toBeVisible();
  const px = await tokenLabelFontPx(label);
  expect(
    px,
    `${view}: D18 — имя токена не меньше ${TOKEN_LABEL_MIN_PX} px`,
  ).toBeGreaterThanOrEqual(TOKEN_LABEL_MIN_PX);
}

/**
 * UI-9: полное имя сцены в шапке. На <lg блок сцены занимает отдельную
 * строку и переносится (до двух строк), поэтому заголовок не обрезан ни по
 * ширине, ни по высоте и не сжат в «Bridg…»/«Transf…». На lg+ —
 * центрированный блок в одну строку.
 */
async function expectSceneTitleFull(
  page: Page,
  expectedName: string,
  layout: 'row' | 'inline',
): Promise<void> {
  const header = page.getByTestId('display-screen').locator('header');
  const title = page.getByTestId('display-scene-title');
  await expect(title).toBeVisible();
  await expect(title).toHaveText(expectedName);

  const box = await requireBox(title, 'заголовок сцены');
  const metrics = await title.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    whiteSpace: getComputedStyle(element).whiteSpace,
  }));
  expect(
    metrics.scrollWidth,
    'UI-9: заголовок сцены не обрезан по ширине',
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(
    metrics.scrollHeight,
    'UI-9: заголовок сцены не обрезан по высоте',
  ).toBeLessThanOrEqual(metrics.clientHeight + 1);

  if (layout === 'row') {
    // На <lg заголовок на своей строке: блок занимает внутреннюю ширину
    // шапки (минус её боковые отступы px-6), перенос разрешён.
    const headerBox = await requireBox(header, 'шапка экрана');
    expect(
      box.width,
      'UI-9: блок сцены занимает отдельную строку',
    ).toBeGreaterThanOrEqual(headerBox.width - 2 * 24 - 2);
    expect(
      metrics.whiteSpace,
      'UI-9: на узком экране заголовок переносится, а не режется',
    ).not.toBe('nowrap');
    const brand = await requireBox(page.getByTestId('display-brand'), 'бренд');
    const status = await requireBox(
      page.getByTestId('display-status'),
      'статус',
    );
    expect(
      box.y,
      'UI-9: строка сцены ниже строки бренда',
    ).toBeGreaterThanOrEqual(brand.y + brand.height - 1);
    expect(
      box.y,
      'UI-9: строка сцены ниже строки статуса',
    ).toBeGreaterThanOrEqual(status.y + status.height - 1);
  } else {
    expect(
      metrics.whiteSpace,
      'UI-9: на lg+ заголовок остаётся в одну строку',
    ).toBe('nowrap');
  }
}

/**
 * UI-12: на телефоне легенда и подпись сетки — под картой, в потоке, а не
 * оверлеем поверх неё. Проверяет, что легенда ниже карты и не пересекает
 * подписи токенов, а сам ряд не вылезает вбок.
 */
async function expectLegendBelowMap(page: Page): Promise<void> {
  const map = await requireBox(page.getByTestId('display-scene'), 'карта');
  const overlay = page.getByTestId('display-legend-overlay');
  const inline = page.getByTestId('display-legend-inline');
  await expect(overlay, 'на телефоне оверлея легенды нет').toBeHidden();
  await expect(inline, 'легенда под картой видна').toBeVisible();
  await expect(inline).toContainText('5 ft grid');

  const legend = await requireBox(inline, 'легенда под картой');
  expect(
    legend.y,
    'UI-12: легенда ниже карты, а не поверх неё',
  ).toBeGreaterThanOrEqual(map.y + map.height - 1);
  const inlineOverflow = await inline.evaluate(
    (element) => element.scrollWidth - element.clientWidth,
  );
  expect(
    inlineOverflow,
    'UI-12: ряд легенды не вылезает вбок',
  ).toBeLessThanOrEqual(1);

  const labels = page.getByTestId('token-label');
  const count = await labels.count();
  expect(count, 'на карте есть подписи токенов').toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const labelBox = await requireBox(
      labels.nth(index),
      `подпись токена #${index}`,
    );
    expect(
      boxesOverlap(legend, labelBox),
      `UI-12: подпись токена #${index} не перекрыта легендой`,
    ).toBe(false);
  }
}

test.describe('экран игроков', () => {
  /**
   * Общий вход в ТВ-кадр: две проверки делят один и тот же setup (1920×1080,
   * английский, тёмная тема), поэтому повторяли бы его четыре строки.
   */
  async function prepareTv(page: Page, context: BrowserContext) {
    const display = getDisplayParty();
    test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await prepare(context, {
      authenticated: false,
      language: 'en',
      theme: 'dark',
    });
    return display!;
  }

  async function openTv(page: Page, context: BrowserContext) {
    const display = await prepareTv(page, context);
    await openApp(page, `/display/${display.token}`);
    await expect(page.getByTestId('display-screen')).toBeVisible();
    await expectDisplayLive(page);
    return display;
  }

  test(
    'ТВ 1920×1080: диорама, скос, плоская карта, три темы и RU',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await openTv(page, context);

      // UI-9: на ТВ имя сцены видно целиком в одну строку (блок сцены —
      // по центру). UI-12: легенда остаётся оверлеем у нижнего
      // края карты, подкарточный ряд — только телефонный.
      await expectSceneTitleFull(page, 'Bridge over the canyon', 'inline');
      await expect(page.getByTestId('display-legend-overlay')).toBeVisible();
      await expect(page.getByTestId('display-legend-inline')).toBeHidden();
      // UI-13: на ТВ футер остаётся в одну строку и не вылезает вбок.
      await expectDisplayFooterFits(page);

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
      // Кольцо хода лежит внутри базы, HP — снаружи базы: кольца не
      // пересекаются (UI-15); ниже — полосы, зазор и цвета.
      const diorama = page.getByTestId('diorama-svg');
      await expect(page.getByTestId('diorama-token-turn-ring')).toHaveCount(1);
      await expectTurnRingSeparated(page, {
        view: 'diorama',
        tokenId: BRIDGE_TOKEN_IDS.pc,
        tone: 'high',
      });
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
      // Имя токена читается на ТВ — не меньше 12 px по факту отрисовки.
      await expectTokenLabelD18(page, 'diorama-token-label', 'diorama');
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
      // Flat: кегль 0.32 клетки, на экране ≥ 12 px.
      await expectTokenLabelD18(page, 'token-label', 'flat');
      await expectTurnRingSeparated(page, {
        view: 'flat',
        tokenId: BRIDGE_TOKEN_IDS.pc,
        tone: 'high',
      });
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
      // Skew: подпись наклонена, но кегль букв ≥ 12 px — ширина
      // изометрического кадра компенсирована в рендерере.
      await expectTokenLabelD18(page, 'token-label', 'skew');
      await expectTurnRingSeparated(page, {
        view: 'skew',
        tokenId: BRIDGE_TOKEN_IDS.pc,
        tone: 'high',
      });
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
      await expectDisplayLive(page);

      // UI-9: на 810 блок сцены уходит на отдельную строку, и имя видно
      // целиком, а не «Bridg…».
      await expectSceneTitleFull(page, 'Bridge over the canyon', 'row');
      // UI-12: на планшете легенда остаётся оверлеем (она не закрывает
      // контент), подкарточный ряд показывается только на телефоне.
      await expect(page.getByTestId('display-legend-overlay')).toBeVisible();
      await expect(page.getByTestId('display-legend-inline')).toBeHidden();

      // Планшет остаётся плоским, группы видов нет.
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);
      // В md-диапазоне (768–1023) `md:aspect-auto` снимает пропорцию карты до
      // включения `lg:h-full`, и она может схлопнуться в нулевую высоту.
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
      await expectDisplayLive(page);
      await expect(page.getByTestId('display-scene')).toBeVisible();
      await expect(page.getByTestId('display-view-group')).toHaveCount(0);

      // UI-9: на 412 имя сцены — на своей строке и целиком, а не «Bridge
      // ove…». UI-12: легенда и подпись сетки под картой, в потоке: низ
      // карты, остров и подписи токенов открыты.
      await expectSceneTitleFull(page, 'Bridge over the canyon', 'row');
      await expectLegendBelowMap(page);
      await expectDisplayFooterFits(page);
      await expectNoRawI18nKeys(page, 'экран игроков (телефон, en)');
      await expectNoHorizontalOverflow(page);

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
    'телефон: масштаб интерфейса 60% заполняет экран в обеих ориентациях',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');

      await context.addInitScript(() => {
        try {
          localStorage.setItem('ui-scale', '0.6');
        } catch {
          /* storage недоступен — не критично */
        }
      });
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      await openApp(page, `/display/${display!.token}`);
      await expect(page.getByTestId('display-screen')).toBeVisible();
      await expectDisplayLive(page);

      // Храповик Chrome Android: без minimum-scale=1 широкая оболочка UI scale
      // 60% (166.7vw) ужимала страницу ниже 100%, и фиксированный корень
      // занимал ~60% экрана. Проверяем мета-тег и фактический кадр.
      const meta = page.locator('meta[name="viewport"]');
      await expect(meta).toHaveAttribute('content', /initial-scale=1/);
      await expect(meta).toHaveAttribute('content', /minimum-scale=1/);
      await expect(meta).toHaveAttribute('content', /maximum-scale=5/);

      const layout = async () =>
        page.evaluate(() => {
          const rect = (selector: string) => {
            const el = document.querySelector(selector);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height };
          };
          return {
            width: window.innerWidth,
            height: window.innerHeight,
            uiScale: getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim(),
            viewportScale: window.visualViewport?.scale ?? null,
            wrapper: rect('[data-ui-scale-wrapper]'),
            screen: rect('[data-testid="display-screen"]'),
          };
        });

      for (const orientation of ['portrait', 'landscape'] as const) {
        if (orientation === 'landscape') {
          await page.setViewportSize({ width: 839, height: 412 });
          await expect(page.getByTestId('display-screen')).toBeVisible();
          await page.waitForTimeout(300);
        }
        const current = await layout();
        expect(current.uiScale, `${orientation}: масштаб 60%`).toBe('0.6');
        expect(current.viewportScale, `${orientation}: страница не ужата`).toBe(
          1,
        );
        for (const [name, box] of [
          ['оболочка', current.wrapper],
          ['экран', current.screen],
        ] as const) {
          expect(box, `${orientation}: ${name}`).not.toBeNull();
          expect(
            Math.abs(box!.x),
            `${orientation}: ${name} — левый край`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(box!.y),
            `${orientation}: ${name} — верхний край`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(box!.w - current.width),
            `${orientation}: ${name} — ширина`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(box!.h - current.height),
            `${orientation}: ${name} — высота`,
          ).toBeLessThanOrEqual(1);
        }
        await expectNoHorizontalOverflow(page);
        await screenshotPage(
          page,
          orientation === 'portrait'
            ? 'display-tv-mobile-ui-scale-60-en.png'
            : 'display-tv-mobile-landscape-ui-scale-60-en.png',
        );
      }
    },
  );

  test(
    'ТВ: живой SSE обновляет кадр, а отзыв закрывает поток',
    { tag: ['@desktop'] },
    async ({ browser, page, context }) => {
      const { scratch, tv } = await openMotionScratchTv(browser, page, context);
      try {
        await expect(tv.page.getByTestId('display-scene-title')).toHaveText(
          'TV motion',
        );
        await expectDisplayLive(tv.page);
        const polls = watchDisplayPolls(tv.page, scratch.token);
        await tv.page.waitForTimeout(3000);
        expect(polls(), 'в live-режиме нет периодического GET').toBe(0);

        const renamed = await page.request.patch(
          `/api/parties/${scratch.partyId}/scenes/${scratch.sceneId}`,
          {
            headers: { 'If-Match': '*' },
            data: { name: 'SSE live updated' },
          },
        );
        expect(renamed.status(), 'PATCH имени сцены').toBe(200);
        await expect(tv.page.getByTestId('display-scene-title')).toHaveText(
          'SSE live updated',
        );
        await expect.poll(polls, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
        await tv.page.waitForTimeout(3000);
        expect(
          polls(),
          'changed даёт один GET, без 2,5-секундного опроса',
        ).toBe(1);

        const revoked = await page.request.delete(
          `/api/parties/${scratch.partyId}/display`,
        );
        expect(revoked.status(), 'DELETE display-ссылки').toBe(200);
        await expect(tv.page.getByTestId('display-unavailable')).toBeVisible({
          timeout: 10_000,
        });
        await expect(tv.page.getByTestId('display-screen')).toHaveCount(0);
      } finally {
        await tv.context.close();
      }
    },
  );

  test(
    'ТВ: при отключённом SSE включается резервный опрос',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const display = await prepareTv(page, context);
      await page.route(
        `**/api/display/${encodeURIComponent(display.token)}/events`,
        (route) => route.abort(),
      );
      const polls = watchDisplayPolls(page, display.token);
      await openApp(page, `/display/${display.token}`);
      await expect(page.getByTestId('display-screen')).toBeVisible();
      await expect(page.getByTestId('display-refresh-mode')).toHaveAttribute(
        'data-mode',
        'fallback',
      );
      await expect(page.getByTestId('display-refresh-mode')).toContainText(
        'auto-refresh',
      );
      await expect.poll(polls, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
      await expect(page.getByTestId('diorama-svg')).toBeVisible();
      await expectNoRawI18nKeys(page, 'экран игроков в fallback (en)');
    },
  );

  test(
    'ТВ: аудит 360, 768 и 1024 — плоская карта без overflow',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной дисплейной ссылки (нужен data-dir)');
      await prepare(context, {
        authenticated: false,
        language: 'en',
        theme: 'dark',
      });
      for (const [width, height] of [
        [360, 800],
        [768, 1024],
        [1024, 768],
      ] as const) {
        await page.setViewportSize({ width, height });
        await openApp(page, `/display/${display!.token}`);
        await expect(page.getByTestId('display-screen')).toBeVisible();
        await expect(page.getByTestId('display-brand')).toBeVisible();
        await expect(page.getByTestId('display-scene-title')).toContainText(
          'Bridge over the canyon',
        );
        await expect(page.getByTestId('display-status')).toBeVisible();
        await expect(page.getByTestId('display-scene')).toBeVisible();
        await expect(page.getByTestId('display-view-group')).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
      }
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
