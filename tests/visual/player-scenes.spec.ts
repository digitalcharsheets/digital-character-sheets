import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { openPlayerScenesTab } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  screenshotPage,
} from './helpers';

/**
 * Вкладка «Сцены» игрока: только сцены с флагом `visibleToPlayers`, только
 * чтение. Редакторских контролов здесь быть не должно, а блок «Экран стола» —
 * тот же `DisplayLinkBox`, что у мастера: те же статус, адрес, открытие и
 * копирование, но без выпуска/перевыпуска/отзыва ссылки.
 */
test.describe('сцены игрока', () => {
  test(
    'desktop: read-only карта открытой сцены',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет посеянной сцены (нужен data-dir)');

      await openPlayerScenesTab(page, context, display!.id);
      await expect(page.getByTestId('player-scenes')).toContainText(
        'Bridge over the canyon',
      );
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
      await expect(
        linkBox.getByRole('link', { name: 'Open screen' }),
      ).toHaveAttribute('href', `/display/${display!.token}`);

      await expect(page.getByTestId('scene-editor')).toHaveCount(0);
      await expect(page.getByTestId('scene-resize-handle')).toHaveCount(0);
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
    },
  );
});
