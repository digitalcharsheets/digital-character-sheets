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
 * правки и edit-контролов здесь быть не должно, а блок «Экран стола» — тот же
 * `DisplayLinkBox`, что у мастера: те же статус, адрес, открытие и
 * копирование, но без выпуска/перевыпуска/отзыва ссылки.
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
      // Счётчик токенов считает только видимые: в сцене семь токенов, один
      // скрыт мастером, поэтому на карточке шесть.
      await expect(card).toContainText(BRIDGE_EXPECTED.cardMeta);
      expect(BRIDGE_EXPECTED.cardMeta).toContain(
        `${BRIDGE_EXPECTED.visibleTokenLabels.length} tokens`,
      );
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
      // Игрок получает allowlist: скрытого шамана и маркера скрытых в
      // просмотрщике нет, видимые токены на месте.
      await expect(viewer.locator('[data-token-id]')).toHaveCount(
        BRIDGE_EXPECTED.visibleTokenLabels.length,
      );
      await expect(
        viewer.locator('[data-testid="token-hidden-marker"]'),
      ).toHaveCount(0);
      await expect(viewer).not.toContainText(BRIDGE_EXPECTED.hiddenTokenLabel);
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
