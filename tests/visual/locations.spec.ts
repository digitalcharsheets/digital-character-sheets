import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectDisplayLibrary,
  expectMapPreviewsReady,
  openLocationOverview,
  openScenesTab,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';
import {
  expectLocationListsReadable,
  expectPortalLabelsReadable,
  openLocationPanel,
} from './location-label-helpers';

/**
 * Библиотека сцен мастера: главы, локации и одиночные сцены. Демо-стол
 * `The Glass Canyon` только читается (по нему же идут снимки игрока и
 * редактора), а все мутации — создание, переименование, порядок и удаление —
 * выполняются на временном столе, чтобы параллельные спеки не видели
 * полупустую библиотеку.
 *
 * Обзор локации — единая GM-карта на фиксированном холсте 48×32: токены,
 * HP и маркер скрытых видны (как в редакторе), клик по плитке только
 * выбирает сцену, ТВ переключает явная кнопка «Показать» (её нажатие здесь
 * не проверяем: демо-стол не мутируем), переходы нарисованы стрелками.
 */
test.describe('библиотека сцен', () => {
  test(
    'desktop: глава, локация и одиночные сцены демо-стола',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');

      await openScenesTab(page, context, display!.id);
      await expectDisplayLibrary(page);
      await expect(page.getByTestId('library-on-tv')).toContainText(
        'Live: Bridge over the canyon',
      );
      await expect(page.getByTestId('chapter-select')).toHaveCount(2);
      await expect(page.getByTestId('chapter-title')).toHaveText('Chapter 1');
      await expectNoRawI18nKeys(page, 'библиотека сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'библиотека сцен: axe serious/critical',
      ).toEqual([]);
      await expectLocationListsReadable(page, {
        chapterMeta: 'Locations: 1 · standalone: 1',
      });
      await screenshotPage(page, 'locations-library-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Пустая глава: плитки создания на месте, локаций и сцен нет.
      await page
        .getByTestId('chapter-select')
        .filter({ hasText: 'Chapter 2' })
        .click();
      await expect(page.getByTestId('chapter-title')).toHaveText('Chapter 2');
      await expect(page.getByTestId('location-card')).toHaveCount(0);
      await expect(page.getByTestId('scenes-gallery-empty')).toBeVisible();
      await expect(page.getByTestId('location-create-tile')).toBeVisible();
      await page
        .getByTestId('chapter-select')
        .filter({ hasText: 'Chapter 1' })
        .click();
      await expect(page.getByTestId('location-card')).toHaveCount(1);

      // Обзор локации: фиксированный холст 48×32, сцены — плитки на местах,
      // токены и маркер скрытых видны через GM-превью, переходы — стрелками.
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 3);
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      const map = page.getByTestId('location-map');
      await expect(map).toHaveAttribute('data-cols', '48');
      await expect(map).toHaveAttribute('data-rows', '32');
      await expect(map.getByTestId('location-map-grid')).toBeVisible();
      await expect(page.getByTestId('location-scene-row')).toHaveCount(3);
      await expect(page.getByTestId('location-map-tile')).toHaveCount(3);
      // Токены, ручные HP и маркер скрытых рисуются на карте (GM-превью).
      await expect
        .poll(async () => map.locator('[data-token-id]').count())
        .toBeGreaterThan(0);
      await expect
        .poll(async () =>
          map.locator('[data-testid="token-hidden-marker"]').count(),
        )
        .toBeGreaterThan(0);
      // Активная сцена ТВ — одиночный «Мост», вне локации: плитки не активны.
      await expect(map.locator('[data-active="true"]')).toHaveCount(0);
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Bridge over the canyon',
      );
      // 2D-раскладка из сидов: зал слева, коридор и восточный зал справа.
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'Hall of the drowned' }),
      ).toContainText('x 0 · y 0');
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'Collapsed corridor' }),
      ).toContainText('x 24 · y 0');
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'East chamber' }),
      ).toContainText('x 24 · y 12');
      await expect(
        page
          .getByTestId('location-scene-row')
          .locator('[data-preview-state="ready"]'),
      ).toHaveCount(3);
      // Переходы локации: шесть связей (по два у каждой сцены) — и во
      // вкладке «Переходы», и стрелками на карте с подписями.
      await openLocationPanel(page, 'portals');
      await expect(page.getByTestId('location-portal-row')).toHaveCount(6);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(6);
      await expect(page.getByTestId('location-portal-label')).toHaveCount(6);
      await expect(
        page.getByTestId('location-portal-label').filter({
          // Точное совпадение: «Back to the corridor» тоже содержит подстроку.
          hasText: /^To the corridor$/,
        }),
      ).toHaveCount(1);
      await expect(
        page.getByTestId('location-portal-row').filter({
          hasText: 'Collapsed corridor → Hall of the drowned',
        }),
      ).toContainText('Back to the hall');
      // Чипы переходов разведены: не перекрывают друг друга, подписи сцен и
      // края карты, а текст каждого читается целиком.
      await expectPortalLabelsReadable(page, { expected: 6 });
      // Списки сцен и переходов в узкой панели не обрезают имена и цели
      // (хелпер сам переключает вкладки и возвращает «Сцены в локации»).
      await expectLocationListsReadable(page, { scenes: 3, transitions: 6 });
      // Кадр вкладки «Переходы»: список переходов и те же стрелки на карте.
      await openLocationPanel(page, 'portals');
      await screenshotPage(page, 'locations-overview-portals-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
      await openLocationPanel(page, 'scenes');

      // Клик по плитке только выбирает сцену и не включает ТВ.
      const tiles = page.getByTestId('location-map-tile');
      await tiles.nth(0).click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'Hall of the drowned',
      );
      await expect(tiles.nth(0)).toHaveAttribute('data-selected', 'true');
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'Hall of the drowned' }),
      ).toHaveAttribute('data-selected', 'true');
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Bridge over the canyon',
      );
      await expect(page.getByTestId('location-selected-show')).toBeVisible();
      await expect(
        page.getByTestId('location-selected-scene'),
      ).not.toHaveAttribute('data-active', 'true');
      await expect(page.getByTestId('location-show')).toHaveCount(3);

      // Выбор переходит на другую плитку, ТВ остаётся прежним.
      await tiles.nth(1).click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'Collapsed corridor',
      );
      await expect(tiles.nth(0)).not.toHaveAttribute('data-selected', 'true');
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Bridge over the canyon',
      );
      await tiles.nth(0).click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'Hall of the drowned',
      );

      // Зум и возврат к «вписать» — локальные для мастера, ТВ не трогают.
      await page.getByTestId('location-map-zoom-in').click();
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      await expect(page.getByTestId('location-map-zoom')).toHaveText('125%');
      await page.getByTestId('location-map-zoom-fit').click();
      await expect(map).toHaveAttribute('data-zoom', '1.00');

      await expectNoRawI18nKeys(page, 'обзор локации (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'обзор локации: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'locations-overview-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Возврат в библиотеку возвращает фокус на карточку локации.
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect(page.getByTestId('location-open-button')).toBeFocused();
    },
  );

  const themeScreenshots = {
    dark: {
      library: 'locations-library-dark-en.png',
      overview: 'locations-overview-dark-en.png',
      addScene: 'locations-add-scene-dark-en.png',
    },
    warm: {
      library: 'locations-library-warm-en.png',
      overview: 'locations-overview-warm-en.png',
      addScene: 'locations-add-scene-warm-en.png',
    },
  } as const;

  for (const theme of ['dark', 'warm'] as const) {
    test(
      `desktop: библиотека, обзор и диалог в теме ${theme}`,
      { tag: '@desktop' },
      async ({ page, context }) => {
        const display = getDisplayParty();
        test.skip(!display, 'нет демо-стола (нужен data-dir)');
        const shots = themeScreenshots[theme];

        await prepare(context, {
          account: 'display',
          language: 'en',
          theme,
        });
        await openApp(page, `/tables/${display!.id}?tab=scenes&legacy=1`);
        await expect(page.getByTestId('scenes-library')).toBeVisible();
        await expectMapPreviewsReady(page, 3);
        await expectNoHorizontalOverflow(page);
        expect(
          await blockingViolations(page),
          `библиотека (${theme}): axe serious/critical`,
        ).toEqual([]);
        await expectLocationListsReadable(page, {
          chapterMeta: 'Locations: 1 · standalone: 1',
        });
        await screenshotPage(page, shots.library, {
          mask: [page.getByTestId('display-link-url')],
          maskColor: '#e2e2e6',
        });

        await openLocationOverview(page, 'Flooded crypt');
        await expectMapPreviewsReady(page, 3);
        await openLocationPanel(page, 'portals');
        await expect(page.getByTestId('location-portal-row')).toHaveCount(6);
        await expectPortalLabelsReadable(page, { expected: 6 });
        await expectLocationListsReadable(page, { scenes: 3, transitions: 6 });
        // Выбранная сцена: панель с «Показать» и подсветка строки/плитки.
        await page.getByTestId('location-map-tile').nth(0).click();
        await expect(page.getByTestId('location-selected-name')).toHaveText(
          'Hall of the drowned',
        );
        await expect(
          page
            .getByTestId('location-scene-row')
            .locator('[data-preview-state="ready"]'),
        ).toHaveCount(3);
        await expectNoHorizontalOverflow(page);
        expect(
          await blockingViolations(page),
          `обзор (${theme}): axe serious/critical`,
        ).toEqual([]);
        await screenshotPage(page, shots.overview, {
          mask: [page.getByTestId('display-link-url')],
          maskColor: '#e2e2e6',
        });

        await page.getByTestId('location-add-scene').click();
        const addDialog = page.getByTestId('add-scene-dialog');
        await expect(addDialog).toBeVisible();
        expect(
          await blockingViolations(page),
          `диалог добавления (${theme}): axe serious/critical`,
        ).toEqual([]);
        await screenshotPage(page, shots.addScene, {
          mask: [page.getByTestId('display-link-url')],
          maskColor: '#e2e2e6',
        });
        await addDialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(addDialog).toHaveCount(0);
      },
    );
  }

  test(
    'phone: библиотека и обзор только читают',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');

      await openScenesTab(page, context, display!.id);
      await expect(
        page.getByText('Editing scenes and locations is available on desktop', {
          exact: false,
        }),
      ).toBeVisible();
      await expect(page.getByTestId('location-card')).toHaveCount(1);
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);
      await expect(page.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(page.getByTestId('location-menu')).toHaveCount(0);
      await expect(page.getByTestId('chapter-create')).toHaveCount(0);
      await expect(page.getByTestId('location-create-tile')).toHaveCount(0);
      await expect(page.getByTestId('scene-create-tile')).toHaveCount(0);
      // На телефоне карточка локации ниже первого экрана: прокручиваем к ней,
      // чтобы ленивые превью загрузились и кадр был детерминирован.
      await page.getByTestId('location-card').scrollIntoViewIfNeeded();
      await expectMapPreviewsReady(page, 3);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'библиотека (телефон): axe serious/critical',
      ).toEqual([]);
      await expectLocationListsReadable(page, {
        chapterMeta: 'Locations: 1 · standalone: 1',
      });
      await screenshotPage(page, 'locations-library-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 3);
      await expect(page.getByTestId('location-scene-row')).toHaveCount(3);
      await expect(page.getByTestId('location-edit-layout')).toHaveCount(0);
      await expect(page.getByTestId('location-edit')).toHaveCount(0);
      await expect(page.getByTestId('location-add-scene')).toHaveCount(0);
      await expect(page.getByTestId('location-new-scene')).toHaveCount(0);
      await expect(page.getByTestId('location-show')).toHaveCount(0);
      await expect(page.getByTestId('location-scene-edit')).toHaveCount(0);
      await expect(page.getByTestId('location-selected-show')).toHaveCount(0);
      await expect(page.getByTestId('location-map-zoom-in')).toHaveCount(0);
      // Переходы на телефоне видны во вкладке, но не редактируются. Все
      // шесть подписей на тесном превью разведены и читаются, ничего не
      // наложено.
      await openLocationPanel(page, 'portals');
      await expect(page.getByTestId('location-portal-row')).toHaveCount(6);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(6);
      await expect(page.getByTestId('location-portal-add')).toHaveCount(0);
      await expect(page.getByTestId('location-portal-edit')).toHaveCount(0);
      await expect(page.getByTestId('location-portal-delete')).toHaveCount(0);
      await expectPortalLabelsReadable(page, { expected: 6 });
      await expectLocationListsReadable(page, { scenes: 3, transitions: 6 });
      // GM-карта и на телефоне показывает токены и маркер скрытых.
      const map = page.getByTestId('location-map');
      await expect
        .poll(async () => map.locator('[data-token-id]').count())
        .toBeGreaterThan(0);
      await expect
        .poll(async () =>
          map.locator('[data-testid="token-hidden-marker"]').count(),
        )
        .toBeGreaterThan(0);
      await expect(
        page
          .getByTestId('location-scene-row')
          .locator('[data-preview-state="ready"]'),
      ).toHaveCount(3);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'обзор (телефон): axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'locations-overview-mobile-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
    },
  );
});
