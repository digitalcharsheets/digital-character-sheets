import { expect, test } from '@playwright/test';

import { BRIDGE_EXPECTED } from '../support/visual-seed-scenes';
import { blockingViolations } from './axe';
import { openPlayerScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  screenshotPage,
} from './helpers';

/**
 * Вкладка «Сцены» игрока: те же витрина и read-only просмотрщик, что у
 * мастера, но только сцены с флагом `visibleToPlayers`. Редактора, режима
 * правки и edit-контролов здесь быть не должно. Блок «Экран стола» теперь
 * живёт на странице стола под вкладками (D92) и виден на всех вкладках; у
 * игрока это тот же `DisplayLinkBox`, что у мастера: статус, адрес, открытие
 * и копирование, но без выпуска/перевыпуска/отзыва ссылки.
 */
test.describe('сцены игрока', () => {
  test(
    'desktop: витрина и read-only просмотрщик',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openPlayerScenesTab(page, context, display!.id);
      // Витрина та же, что у мастера: карточка, превью, счётчики; активная
      // сцена открыта игрокам и отмечена кольцом, а не текстовым бейджем.
      // Главы и локации — оболочка мастера, поэтому у игрока список плоский.
      const panel = page.getByTestId('player-scenes');
      await expect(panel.getByTestId('scenes-gallery')).toBeVisible();
      await expect(panel.getByTestId('scene-gallery-card')).toHaveCount(1);
      const card = panel.getByTestId('scene-gallery-card').first();
      await expect(card).toContainText(BRIDGE_EXPECTED.name);
      await expect(card).not.toContainText('On screen');
      await expect(card).toHaveClass(/ring-2/);
      // У игрока на карточке только фигуры: токены в player-видах не
      // показываются и не считаются вовсе (Q1).
      const shapesMeta = BRIDGE_EXPECTED.cardMeta.split(' · ')[0];
      await expect(card).toContainText(shapesMeta);
      await expect(card).not.toContainText('tokens');
      // Локация, открытая игрокам, показывается отдельным блоком над сценой.
      await expect(panel.getByTestId('player-locations')).toBeVisible();
      const locationCard = panel
        .getByTestId('player-location-card')
        .filter({ hasText: 'Flooded crypt' });
      await expect(locationCard).toHaveCount(1);
      await expect(locationCard).toHaveAttribute('data-audience', 'player');
      await expect(locationCard).toContainText('Scenes: 3');
      await expect(locationCard).toContainText('48×32 cells');
      // Карточка локации — тот же шаблон, что у мастера: превью 16:10,
      // название, счётчики, «Открыть локацию»; но превью композитное и без
      // токенов/порталов, а GM-меню и GM-карты нет (D96).
      await expect(
        locationCard.getByTestId('player-location-map'),
      ).toHaveAttribute('data-preview-state', 'ready');
      await expect(
        locationCard.getByTestId('player-location-preview'),
      ).toBeVisible();
      await expect(
        locationCard.getByTestId('player-location-open'),
      ).toBeVisible();
      await expect(locationCard.locator('[data-token-id]')).toHaveCount(0);
      await expect(locationCard.getByTestId('scene-portal-marker')).toHaveCount(
        0,
      );
      await expect(locationCard.getByTestId('location-menu')).toHaveCount(0);
      await expect(locationCard.getByTestId('location-preview')).toHaveCount(0);
      await expect(panel.getByTestId('location-map')).toHaveCount(0);
      // Редакторских контролов у игрока нет ни в карточке, ни на вкладке.
      await expect(panel.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(panel.getByTestId('scene-gallery-activate')).toHaveCount(0);
      await expect(panel.getByTestId('scene-gallery-delete')).toHaveCount(0);
      await expect(panel.getByTestId('scene-create-tile')).toHaveCount(0);
      await expect(panel.getByTestId('scene-editor')).toHaveCount(0);
      await expect(panel.getByTestId('scene-editor-overlay')).toHaveCount(0);
      await expect(panel.getByTestId('scenes-library')).toHaveCount(0);
      await expect(panel.getByTestId('location-card')).toHaveCount(0);
      await expect(panel.getByTestId('chapter-list')).toHaveCount(0);
      await expect(card.locator('[data-preview-state="ready"]')).toBeVisible();
      await expect(
        panel.getByRole('button', { name: 'Edit', exact: true }),
      ).toHaveCount(0);

      // Тот же блок экрана, что у мастера, но только с открытием и копией.
      const linkBox = page.getByTestId('display-link-box');
      await expect(linkBox).toBeVisible();
      await expect(linkBox).toContainText('The link is active.');
      await expect(
        linkBox.getByRole('button', { name: 'Create link' }),
      ).toHaveCount(0);
      await expect(
        linkBox.getByRole('button', { name: 'Reissue link' }),
      ).toHaveCount(0);
      await expect(linkBox.getByRole('button', { name: 'Revoke' })).toHaveCount(
        0,
      );
      await expect(
        linkBox.getByRole('button', { name: 'Copy link' }),
      ).toBeVisible();
      // Ссылка экрана строится от серверного origin (Q5), а не от
      // `window.location`: на LAN-админке она ведёт на LAN-IP, а не на
      // localhost. В visual-прогоне публичный сервер отдаёт свой origin.
      await expect(
        linkBox.getByRole('link', { name: 'Open screen' }),
      ).toHaveAttribute(
        'href',
        new URL(`/display/${display!.token}`, page.url()).toString(),
      );

      await expectNoRawI18nKeys(page, 'сцены игрока (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'сцены игрока: axe serious/critical',
      ).toEqual([]);
      // Порт временного сервера в адресе меняется от прогона к прогону:
      // маскируем его, как и в спеке редактора.
      await screenshotPage(page, 'player-scenes-desktop-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Карточка открывает тот же полноэкранный просмотрщик, что у мастера.
      await page.getByTestId('scene-gallery-open').first().click();
      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      await expect(
        page.getByRole('switch', { name: 'Initiative' }),
      ).toHaveCount(0);
      // Игроку токены не показываются вовсе (Q1): ни видимых, ни скрытых,
      // ни подписей/колец; allowlist-вид приходит с пустым `tokens`.
      await expect(viewer.locator('[data-token-id]')).toHaveCount(0);
      await expect(viewer.locator('[data-testid="token-label"]')).toHaveCount(
        0,
      );
      await expect(viewer.getByTestId('token-turn-ring')).toHaveCount(0);
      await expect(
        viewer.locator('[data-testid="token-hidden-marker"]'),
      ).toHaveCount(0);
      await expect(viewer).not.toContainText(BRIDGE_EXPECTED.hiddenTokenLabel);
      await expect(viewer).not.toContainText(
        BRIDGE_EXPECTED.visibleTokenLabels[0],
      );
      expect(
        await blockingViolations(page),
        'просмотр сцены игроком: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'player-scenes-viewer-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // Esc закрывает просмотр и возвращает в галерею.
      await page.keyboard.press('Escape');
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('scenes-gallery')).toBeVisible();
    },
  );

  test(
    'desktop: локация игрока — композитная карта без токенов, клик ведёт в сцену',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openPlayerScenesTab(page, context, display!.id);
      const panel = page.getByTestId('player-scenes');
      const locationCard = panel
        .getByTestId('player-location-card')
        .filter({ hasText: 'Flooded crypt' });
      await expect(locationCard).toBeVisible();
      await expect(
        locationCard.getByTestId('player-location-map'),
      ).toHaveAttribute('data-preview-state', 'ready');
      await expect(
        locationCard.getByTestId('player-location-open'),
      ).toBeVisible();
      // Клик по превью открывает тот же просмотр, что и «Открыть локацию».
      await locationCard.getByTestId('player-location-preview').click();

      const locationViewer = page.getByTestId('player-location-viewer');
      await expect(locationViewer).toBeVisible();
      await expect(
        locationViewer.getByTestId('player-location-viewer-title'),
      ).toHaveText('Flooded crypt');
      // Композитная карта — тот же SceneSvg, что у сцены; токенов, порталов
      // и «В эфире» у игрока нет.
      await expect(locationViewer.getByTestId('display-scene')).toBeVisible();
      await expect(locationViewer.locator('[data-token-id]')).toHaveCount(0);
      await expect(
        locationViewer.locator('[data-testid="scene-portal-marker"]'),
      ).toHaveCount(0);
      await expect(
        locationViewer.locator('[data-testid="token-label"]'),
      ).toHaveCount(0);
      await expect(
        locationViewer.getByRole('button', { name: 'Open overview' }),
      ).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'локация игрока (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'локация игрока: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'player-location-viewer-desktop-en.png', {
        maskAvatar: false,
      });

      // Клик по области сцены Hall (0,0) открывает её просмотр; сцена лежит в
      // открытой локации, поэтому доступна даже со скрытым собственным флагом.
      const frame = locationViewer.getByTestId('player-location-viewer-frame');
      const box = await frame.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(
        box!.x + box!.width * 0.25,
        box!.y + box!.height * 0.25,
      );
      const sceneViewer = page.getByTestId('scene-viewer');
      await expect(sceneViewer).toBeVisible();
      await expect(sceneViewer).toContainText('Hall of the drowned');
      // В сцене игрока токенов тоже нет.
      await expect(sceneViewer.locator('[data-token-id]')).toHaveCount(0);
      await expect(page.getByTestId('player-location-viewer')).toHaveCount(0);

      // Esc закрывает сцену и возвращает в витрину с локациями.
      await page.keyboard.press('Escape');
      await expect(sceneViewer).toHaveCount(0);
      await expect(page.getByTestId('player-locations')).toBeVisible();
    },
  );

  test(
    'phone: витрина карточками и полноэкранный просмотр',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openPlayerScenesTab(page, context, display!.id);
      const panel = page.getByTestId('player-scenes');
      await expect(panel.getByTestId('scenes-gallery')).toBeVisible();
      await expect(panel.getByTestId('scene-gallery-card')).toHaveCount(1);
      await expect(panel.getByTestId('scene-gallery-edit')).toHaveCount(0);
      await expect(panel.getByTestId('scene-gallery-activate')).toHaveCount(0);
      await expect(panel.getByTestId('scene-gallery-delete')).toHaveCount(0);
      await expect(panel.getByTestId('scene-create-tile')).toHaveCount(0);
      await expect(panel.getByTestId('scene-editor')).toHaveCount(0);
      await expect(panel.getByTestId('scenes-library')).toHaveCount(0);
      await expect(panel.getByTestId('location-card')).toHaveCount(0);
      await expect(
        panel
          .getByTestId('scene-gallery-card')
          .locator('[data-preview-state="ready"]'),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'сцены игрока (телефон): axe serious/critical',
      ).toEqual([]);

      await page.getByTestId('scene-gallery-open').first().click();
      const viewer = page.getByTestId('scene-viewer');
      await expect(viewer).toBeVisible();
      // Просмотрщик занимает весь вьюпорт телефона, как у мастера.
      const viewport = page.viewportSize();
      const box = await viewer.boundingBox();
      expect(viewport).not.toBeNull();
      expect(box).not.toBeNull();
      expect(box!.x).toBe(0);
      expect(box!.y).toBe(0);
      // Размеры округляем: DPR телефона даёт дробные CSS-пиксели.
      expect(Math.round(box!.width)).toBe(viewport!.width);
      expect(Math.round(box!.height)).toBe(viewport!.height);
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
      await page.getByTestId('scene-viewer-close').click();
      await expect(viewer).toHaveCount(0);
      await expect(page.getByTestId('scenes-gallery')).toBeVisible();
    },
  );
});
