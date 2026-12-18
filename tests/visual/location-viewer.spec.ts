import { expect, test, type Locator, type Page } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  openScenesTab,
  openScratchScenesTab,
  seedCryptParty,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  screenshotPage,
} from './helpers';

/**
 * Просмотр локации: клик по картинке карточки открывает полноэкранный
 * read-only слой с композитной GM-картой (зум/панорама, токены и скрытые),
 * а «Открыть локацию» остаётся переходом в обзор. Сцена с плитки открывается
 * SceneViewer поверх, Esc закрывает только её и возвращает фокус на плитку;
 * «Открыть обзор» уводит в редактор локации, крестик — возвращает фокус на
 * картинку карточки. Демо-стол только читается, мутаций здесь нет.
 */
async function openLocationViewer(page: Page, name: string): Promise<Locator> {
  const card = page
    .getByTestId('location-card')
    .filter({ hasText: name })
    .first();
  await expect(card).toBeVisible();
  await card.getByTestId('location-preview').click();
  const viewer = page.getByTestId('location-viewer');
  await expect(viewer).toBeVisible();
  return viewer;
}

test.describe('просмотр локации', () => {
  test(
    'desktop: просмотр с карты, сцена поверх, Esc и переход в обзор',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');
      await openScenesTab(page, context, display!.id);
      await expectMapPreviewsReady(page, 3);

      const card = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first();
      const preview = card.getByTestId('location-preview');
      await expect(preview).toHaveAttribute(
        'aria-label',
        'View location “Flooded crypt”',
      );
      // Кнопка обзора осталась отдельной и ведёт в редактор, а не в просмотр.
      await expect(card.getByTestId('location-open-button')).toBeVisible();

      await preview.click();
      const viewer = page.getByTestId('location-viewer');
      await expect(viewer).toBeVisible();
      await expect(
        page.getByRole('dialog', { name: 'Location “Flooded crypt”' }),
      ).toBeVisible();
      await expect(viewer.getByTestId('location-viewer-title')).toHaveText(
        'Flooded crypt',
      );
      // Статус эфира в read-only просмотре — один индикатор в шапке.
      await expect(viewer.getByTestId('location-viewer-on-tv')).toContainText(
        'Live: Bridge over the canyon',
      );
      const meta = viewer.getByTestId('location-viewer-meta');
      await expect(meta).toContainText('Scenes: 3 · 48×32 cells');
      await expect(meta).toContainText(
        'Read-only view · drag to pan · click a scene to open it · Esc to close',
      );
      await expect(viewer.getByTestId('location-viewer-close')).toHaveAttribute(
        'aria-label',
        'Close location',
      );

      const map = viewer.getByTestId('location-map');
      await expect(map).toHaveAttribute('data-cols', '48');
      await expect(map).toHaveAttribute('data-rows', '32');
      await expect(map.getByTestId('location-map-tile')).toHaveCount(3);
      await expect(map.locator('[data-preview-state="ready"]')).toHaveCount(3, {
        timeout: 15_000,
      });
      // GM-превью: токены и маркер скрытых видны и в полноэкранном просмотре.
      await expect
        .poll(async () => map.locator('[data-token-id]').count())
        .toBeGreaterThan(0);
      await expect
        .poll(async () =>
          map.locator('[data-testid="token-hidden-marker"]').count(),
        )
        .toBeGreaterThan(0);

      // Переходы локации видны в просмотрщике только для чтения: 6 стрелок и
      // подписей демо-«Flooded crypt», ручек перетаскивания нет.
      await expect(map.getByTestId('location-map-portals')).toBeVisible();
      await expect(map.getByTestId('location-portal-link')).toHaveCount(6);
      await expect(map.getByTestId('location-portal-label')).toHaveCount(6);
      await expect(map.getByTestId('location-portal-handle')).toHaveCount(0);

      // Зум и «вписать» — штатные контролы LocationMap.
      await map.getByTestId('location-map-zoom-in').click();
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      await expect(map.getByTestId('location-map-zoom')).toHaveText('125%');
      await map.getByTestId('location-map-zoom-fit').click();
      await expect(map).toHaveAttribute('data-zoom', '1.00');
      await expect(map).toHaveAttribute('data-pan', '0.00,0.00');

      await expectNoRawI18nKeys(page, 'просмотр локации (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр локации: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'location-viewer-desktop-en.png', {
        maskAvatar: false,
      });

      const tile = viewer.getByRole('button', {
        name: /^Scene “Hall of the drowned” at 0,0$/,
      });

      // Панорама тянется и с плитки сцены: drag по ней меняет pan, но не
      // открывает SceneViewer.
      await map.getByTestId('location-map-zoom-in').click();
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      const tileBox = await tile.boundingBox();
      expect(tileBox, 'плитка сцены видна').not.toBeNull();
      await page.mouse.move(
        tileBox!.x + tileBox!.width / 2,
        tileBox!.y + tileBox!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        tileBox!.x + tileBox!.width / 2 + 60,
        tileBox!.y + tileBox!.height / 2 + 30,
        { steps: 8 },
      );
      await page.mouse.up();
      await expect(page.getByTestId('scene-viewer')).toHaveCount(0);
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      await expect(map).not.toHaveAttribute('data-pan', '0.00,0.00');
      const tileAfterPan = await tile.boundingBox();
      expect(
        Math.abs((tileAfterPan?.x ?? 0) - tileBox!.x) +
          Math.abs((tileAfterPan?.y ?? 0) - tileBox!.y),
        'плитка сдвинулась вместе с панорамой',
      ).toBeGreaterThan(10);

      // Короткий клик по плитке (без сдвига) открывает SceneViewer поверх
      // просмотра локации.
      await tile.click();
      const sceneViewer = page.getByTestId('scene-viewer');
      await expect(sceneViewer).toBeVisible();
      await expect(viewer).toBeVisible();
      expect(
        await page.evaluate(() => {
          const top = document.elementFromPoint(
            window.innerWidth / 2,
            window.innerHeight / 2,
          );
          return top?.closest('[data-testid="scene-viewer"]') !== null;
        }),
        'SceneViewer лежит поверх просмотра локации',
      ).toBe(true);
      await expect(sceneViewer.getByTestId('scene-viewer-close')).toBeFocused();
      // Tab ведёт SceneViewer, а не слой локации под ним.
      await page.keyboard.press('Tab');
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const layer = document.querySelector(
              '[data-testid="scene-viewer"]',
            );
            return layer?.contains(document.activeElement) ?? false;
          }),
        )
        .toBe(true);

      // Esc закрывает только сцену: просмотр локации остаётся, фокус
      // возвращается на плитку сцены в нём.
      await page.keyboard.press('Escape');
      await expect(sceneViewer).toHaveCount(0);
      await expect(viewer).toBeVisible();
      await expect(tile).toBeFocused();

      // «Открыть обзор» уводит в редактор локации и закрывает просмотр.
      await viewer.getByTestId('location-viewer-overview').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );

      // Кнопка «Открыть локацию» по-прежнему открывает обзор, не просмотр.
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect(page.getByTestId('location-open-button')).toBeFocused();
      await page.getByTestId('location-open-button').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(page.getByTestId('location-viewer')).toHaveCount(0);

      // Крестик закрывает просмотр и возвращает фокус на картинку карточки.
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      const previewAgain = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first()
        .getByTestId('location-preview');
      await previewAgain.click();
      await expect(page.getByTestId('location-viewer')).toBeVisible();
      await page.getByTestId('location-viewer-close').click();
      await expect(page.getByTestId('location-viewer')).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toHaveCount(0);
      await expect(previewAgain).toBeFocused();
    },
  );

  test(
    'desktop: активная сцена локации подсвечена в просмотре',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context);
      const hallId = scratch.sceneIds.Hall;
      const eastId = scratch.sceneIds['East chamber'];
      await openScratchScenesTab(page, scratch.partyId);
      const viewer = await openLocationViewer(page, 'Flooded crypt');
      await expect(viewer.getByTestId('location-viewer-meta')).toContainText(
        'Scenes: 2 · 48×32 cells',
      );
      const map = viewer.getByTestId('location-map');
      await expect(map.getByTestId('location-map-tile')).toHaveCount(2);
      // Hall — активная сцена стола: статус в шапке, плитка — зелёным кольцом
      // и aria-current, без текстового бейджа.
      await expect(viewer.getByTestId('location-viewer-on-tv')).toContainText(
        'Live: Hall',
      );
      await expect(
        map.locator(
          `[data-testid="location-map-tile-wrap"][data-scene-id="${hallId}"]`,
        ),
      ).not.toContainText('Live');
      await expect(
        viewer.locator(
          `[data-testid="location-map-tile"][data-scene-id="${hallId}"]`,
        ),
      ).toHaveAttribute('data-active', 'true');
      await expect(
        viewer.locator(
          `[data-testid="location-map-tile"][data-scene-id="${hallId}"]`,
        ),
      ).toHaveAttribute('aria-current', 'true');
      await expect(
        viewer.locator(
          `[data-testid="location-map-tile"][data-scene-id="${eastId}"]`,
        ),
      ).not.toHaveAttribute('data-active', 'true');

      // Esc закрывает сам просмотр и возвращает фокус на картинку карточки.
      await page.keyboard.press('Escape');
      await expect(viewer).toHaveCount(0);
      await expect(
        page
          .getByTestId('location-card')
          .filter({ hasText: 'Flooded crypt' })
          .first()
          .getByTestId('location-preview'),
      ).toBeFocused();
    },
  );

  test(
    'phone: просмотр локации в read-only вписан в экран',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');
      await openScenesTab(page, context, display!.id);
      const card = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first();
      const viewer = await openLocationViewer(page, 'Flooded crypt');
      const map = viewer.getByTestId('location-map');
      await expect(map.getByTestId('location-map-tile')).toHaveCount(3);
      // На телефоне редактор только читает, но зум просмотра доступен.
      await expect(viewer.getByTestId('location-map-zoom-in')).toBeVisible();
      await map.getByTestId('location-map-zoom-in').click();
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      expect(
        await page.evaluate(() => {
          const layer = document.querySelector(
            '[data-testid="location-viewer"] [data-testid="location-map"]',
          );
          if (!layer) return false;
          const rect = layer.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            rect.left >= -0.5 &&
            rect.top >= -0.5 &&
            rect.right <= window.innerWidth + 0.5 &&
            rect.bottom <= window.innerHeight + 0.5
          );
        }),
        'карта просмотра вписана в экран телефона',
      ).toBe(true);
      await expectNoRawI18nKeys(page, 'просмотр локации (телефон)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр локации (телефон): axe serious/critical',
      ).toEqual([]);
      await viewer.getByTestId('location-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expect(card.getByTestId('location-preview')).toBeFocused();
    },
  );
});
