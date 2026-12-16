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

/**
 * Библиотека сцен мастера: главы, локации и одиночные сцены. Демо-стол
 * `visual-display` только читается (по нему же идут снимки игрока и
 * редактора), а все мутации — создание, переименование, порядок и удаление —
 * выполняются на временном столе, чтобы параллельные спеки не видели
 * полупустую библиотеку.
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
        'On TV: Bridge over the canyon',
      );
      await expect(page.getByTestId('chapter-select')).toHaveCount(2);
      await expect(page.getByTestId('chapter-title')).toHaveText('Chapter 1');
      await expectNoRawI18nKeys(page, 'библиотека сцен (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'библиотека сцен: axe serious/critical',
      ).toEqual([]);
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

      // Обзор локации: сцены на общей сетке, активная сцена ТВ — вне неё.
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 3);
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );
      await expect(page.getByTestId('location-scene-row')).toHaveCount(3);
      await expect(page.getByTestId('location-map-tile')).toHaveCount(3);
      await expect(
        page.getByTestId('location-map').locator('[data-token-id]'),
      ).toHaveCount(0);
      await expect(
        page.getByTestId('location-map').locator('[data-active="true"]'),
      ).toHaveCount(0);
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'On TV: Bridge over the canyon',
      );
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'Hall of the drowned' }),
      ).toContainText('x 0 · y 0');
      await expect(
        page
          .getByTestId('location-scene-row')
          .filter({ hasText: 'East chamber' }),
      ).toContainText('x 24 · y 8');
      await expect(
        page
          .getByTestId('location-scene-row')
          .locator('[data-preview-state="ready"]'),
      ).toHaveCount(3);
      await expectNoRawI18nKeys(page, 'обзор локации (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'обзор локации: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'locations-overview-desktop-en.png');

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
        await openApp(page, `/tables/${display!.id}?tab=scenes`);
        await expect(page.getByTestId('scenes-library')).toBeVisible();
        await expectMapPreviewsReady(page, 3);
        await expectNoHorizontalOverflow(page);
        expect(
          await blockingViolations(page),
          `библиотека (${theme}): axe serious/critical`,
        ).toEqual([]);
        await screenshotPage(page, shots.library, {
          mask: [page.getByTestId('display-link-url')],
          maskColor: '#e2e2e6',
        });

        await openLocationOverview(page, 'Flooded crypt');
        await expectMapPreviewsReady(page, 3);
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
        await screenshotPage(page, shots.overview);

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
    { tag: '@mobile' },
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
      await expect(
        page.getByTestId('location-map').locator('[data-token-id]'),
      ).toHaveCount(0);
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
      await screenshotPage(page, 'locations-overview-mobile-en.png');
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
    },
  );
});
