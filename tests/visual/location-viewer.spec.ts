import { expect, test, type Locator, type Page } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  openScenesLauncherTab,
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
 * read-only слой на общем каркасе `ViewerShell` — композитная GM-карта всех
 * сцен локации через SceneCanvas/SceneSvg (токены и скрытые, маркеры
 * переходов, пан/зум/«Вписать» в футере). Клик по области сцены открывает
 * SceneViewer поверх, Esc закрывает только её и возвращает фокус на рамку
 * карты; «Открыть обзор» уводит в редактор локации, крестик — возвращает
 * фокус на картинку карточки. Демо-стол только читается, мутаций здесь нет.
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

/** Клик по области первой сцены (Hall в (0,0)) композитной карты. */
async function clickHallArea(page: Page, viewer: Locator): Promise<void> {
  const frame = viewer.getByTestId('location-viewer-frame');
  const box = await frame.boundingBox();
  expect(box, 'рамка композитной карты видна').not.toBeNull();
  await page.mouse.click(
    box!.x + box!.width * 0.25,
    box!.y + box!.height * 0.3,
  );
}

test.describe('просмотр локации', () => {
  test(
    'desktop: композит с токенами и переходами, сцена поверх, Esc и обзор',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');
      await openScenesLauncherTab(page, context, display!.id);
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

      // Композитная карта: тот же SceneCanvas/SceneSvg, что у сцены; кадр по
      // контенту. GM видит токены и маркер скрытого токена демо-сцены.
      const canvas = viewer.getByTestId('scene-canvas');
      await expect(canvas).toBeVisible();
      await expect(viewer.getByTestId('display-scene')).toHaveAttribute(
        'data-view',
        'flat',
      );
      const frame = viewer.getByTestId('location-viewer-frame');
      await expect(frame).toBeVisible();
      await expect
        .poll(async () => canvas.locator('[data-token-id]').count())
        .toBeGreaterThan(0);
      await expect
        .poll(async () =>
          canvas.locator('[data-testid="token-hidden-marker"]').count(),
        )
        .toBeGreaterThan(0);

      // Переходы локации в просмотрщике — только маркеры (6 штук), без ручек
      // и без кнопок перехода: это read-only ориентир.
      const portalMarkers = viewer.getByTestId('scene-portal-marker');
      await expect(portalMarkers).toHaveCount(6);
      await expect(portalMarkers.first()).toBeVisible();
      expect(
        await portalMarkers.first().evaluate((element) => element.tagName),
      ).toBe('DIV');
      // Маркеры стоят внутри рамки карты, а не за её пределами.
      const markerBox = await portalMarkers.first().boundingBox();
      const frameBoxForMarkers = await viewer
        .getByTestId('location-viewer-frame')
        .boundingBox();
      expect(markerBox).not.toBeNull();
      expect(frameBoxForMarkers).not.toBeNull();
      expect(markerBox!.x).toBeGreaterThanOrEqual(frameBoxForMarkers!.x - 1);
      expect(markerBox!.y).toBeGreaterThanOrEqual(frameBoxForMarkers!.y - 1);
      expect(markerBox!.x + markerBox!.width).toBeLessThanOrEqual(
        frameBoxForMarkers!.x + frameBoxForMarkers!.width + 1,
      );
      expect(markerBox!.y + markerBox!.height).toBeLessThanOrEqual(
        frameBoxForMarkers!.y + frameBoxForMarkers!.height + 1,
      );

      // Зум и «Вписать» — общий футер просмотра, как у сцены.
      await viewer.getByLabel('Zoom in').click();
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      await viewer.getByRole('button', { name: 'Fit to view' }).click();
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');

      await expectNoRawI18nKeys(page, 'просмотр локации (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'просмотр локации: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'location-viewer-desktop-en.png', {
        maskAvatar: false,
      });

      // Панорама тянется с карты (в т.ч. поверх области сцены): drag меняет
      // pan, но не открывает SceneViewer; после «Вписать» камера в центре.
      await viewer.getByLabel('Zoom in').click();
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      const frameBox = await frame.boundingBox();
      expect(frameBox).not.toBeNull();
      await page.mouse.move(
        frameBox!.x + frameBox!.width / 2,
        frameBox!.y + frameBox!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        frameBox!.x + frameBox!.width / 2 + 60,
        frameBox!.y + frameBox!.height / 2 + 30,
        { steps: 8 },
      );
      await page.mouse.up();
      await expect(page.getByTestId('scene-viewer')).toHaveCount(0);
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      await expect(canvas).not.toHaveAttribute('data-pan', '0,0');
      await viewer.getByRole('button', { name: 'Fit to view' }).click();
      await expect(canvas).toHaveAttribute('data-zoom', '1');
      await expect(canvas).toHaveAttribute('data-pan', '0,0');

      // Короткий клик по области сцены открывает SceneViewer поверх.
      await clickHallArea(page, viewer);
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
      // возвращается на рамку карты в нём.
      await page.keyboard.press('Escape');
      await expect(sceneViewer).toHaveCount(0);
      await expect(viewer).toBeVisible();
      await expect(frame).toBeFocused();

      // «Открыть обзор» уводит в редактор локации и закрывает просмотр.
      await viewer.getByTestId('location-viewer-overview').click();
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('location-title')).toHaveText(
        'Flooded crypt',
      );

      // Кнопка «Открыть» по-прежнему открывает обзор, не просмотр.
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
    'desktop: активная сцена локации — статус в шапке, без бейджа на карте',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context);
      await openScratchScenesTab(page, scratch.partyId);
      const viewer = await openLocationViewer(page, 'Flooded crypt');
      await expect(viewer.getByTestId('location-viewer-meta')).toContainText(
        'Scenes: 2 · 48×32 cells',
      );
      await expect(viewer.getByTestId('location-viewer-on-tv')).toContainText(
        'Live: Hall',
      );
      // Текстового «Live» в самой карте нет: статус показан один раз в шапке.
      await expect(
        viewer.getByTestId('location-viewer-frame'),
      ).not.toContainText('Live');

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
      await openScenesLauncherTab(page, context, display!.id);
      const card = page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .first();
      const viewer = await openLocationViewer(page, 'Flooded crypt');
      const frame = viewer.getByTestId('location-viewer-frame');
      const canvas = viewer.getByTestId('scene-canvas');
      await expect(frame).toBeVisible();
      // На телефоне редактор только читает, но зум просмотра доступен.
      await expect(viewer.getByLabel('Zoom in')).toBeVisible();
      await viewer.getByLabel('Zoom in').click();
      await expect(canvas).toHaveAttribute('data-zoom', '1.25');
      expect(
        await page.evaluate(() => {
          const layer = document.querySelector(
            '[data-testid="location-viewer"] [data-testid="location-viewer-frame"]',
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
