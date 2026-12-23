import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import { seedScratchParty } from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  getDisplayParty,
  getState,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * ─── LANDMARK: TABLE DISPLAY LINK ON EVERY TAB (D92) ──────────────────────
 * «Экран стола» относится к столу целиком, а не к вкладке «Сцены»: блок
 * стоит под полосой вкладок и остаётся на месте при переключении.
 * Мастер видит управление ссылкой (выпуск/перевыпуск/отзыв) на любой
 * вкладке; игрок — только активную ссылку с копированием и открытием, и
 * только когда ссылка есть. Без активной ссылки у игрока блока нет.
 */
const GM_TABS = [
  'overview',
  'characters',
  'notes',
  'handouts',
  'journal',
  'scenes',
  'members',
  'settings',
] as const;
const PLAYER_TABS = [
  'overview',
  'characters',
  'handouts',
  'journal',
  'scenes',
  'members',
] as const;

test.describe('«Экран стола» на всех вкладках', () => {
  test(
    'desktop: мастер — блок и управление ссылкой на каждой вкладке',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Link tabs scratch',
        chapters: ['Chapter One'],
        standalone: [
          { name: 'Link scene', chapter: 0, grid: { cols: 24, rows: 16 } },
        ],
      });
      await openApp(page, `/tables/${scratch.partyId}`);

      const box = page.getByTestId('display-link-box');
      // Ссылки ещё нет: на каждой вкладке мастер видит выпуск, а не заглушку.
      for (const tab of GM_TABS) {
        await page.getByTestId(`tab-${tab}`).click();
        await expect(
          page.locator('[role="tabpanel"][data-state="active"]'),
        ).toBeVisible();
        await expect(box, `блок на вкладке ${tab}`).toBeVisible();
        await expect(box).toHaveAttribute('data-audience', 'gm');
        await expect(box).toHaveAttribute('data-state', 'none');
        await expect(
          box.getByRole('button', { name: 'Create link' }),
          `выпуск на вкладке ${tab}`,
        ).toBeEnabled();
        await expect(page.getByTestId('display-link-url')).toHaveCount(0);
      }

      // Выпуск с вкладки «Настройки» — не со «Сцен»: ссылка появляется сразу
      // и не пропадает при переходе на другие вкладки.
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('settings-panel')).toBeVisible();
      await box.getByRole('button', { name: 'Create link' }).click();
      await expect(box).toHaveAttribute('data-state', 'active');
      const url = await page.getByTestId('display-link-url').textContent();
      expect(url).toContain('/display/');
      await expect(
        box.getByRole('button', { name: 'Reissue link' }),
      ).toBeEnabled();
      await expect(box.getByRole('button', { name: 'Revoke' })).toBeEnabled();
      await expect(
        box.getByRole('button', { name: 'Create link' }),
      ).toHaveCount(0);

      // Вкладка «Журнал»: та же активная ссылка и управление.
      await page.getByTestId('tab-journal').click();
      await expect(
        page.locator('[role="tabpanel"][data-state="active"]'),
      ).toBeVisible();
      await expect(box).toHaveAttribute('data-state', 'active');
      await expect(page.getByTestId('display-link-url')).toHaveText(url!);
      await expect(
        box.getByRole('button', { name: 'Copy link' }),
      ).toBeEnabled();
      await expect(
        box.getByRole('link', { name: 'Open screen' }),
      ).toHaveAttribute('href', /\/display\//);
      // Перезагрузка перед кадром: тост «Ссылка активна» не попадает в снимок,
      // а ссылка восстанавливается с сервера и остаётся на месте.
      await page.reload();
      await expect(box).toHaveAttribute('data-state', 'active');
      await expect(page.getByTestId('display-link-url')).toHaveText(url!);
      await expectNoRawI18nKeys(page, 'экран стола на вкладке «Журнал» (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран стола на вкладке «Журнал»: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'table-gm-display-link-journal-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });

      // Перевыпуск и отзыв тоже работают с не-«Сцен»: старый адрес гаснет, а
      // после отзыва блок снова предлагает выпуск на всех вкладках.
      const oldUrl = url!;
      await box.getByRole('button', { name: 'Reissue link' }).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Reissue link' })
        .click();
      await expect
        .poll(async () => page.getByTestId('display-link-url').textContent())
        .not.toBe(oldUrl);
      const newUrl = await page.getByTestId('display-link-url').textContent();
      await expect(box).toHaveAttribute('data-state', 'active');

      await box.getByRole('button', { name: 'Revoke' }).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Revoke' })
        .click();
      await expect(box).toHaveAttribute('data-state', 'none');
      await expect(page.getByTestId('display-link-url')).toHaveCount(0);
      await expect(
        box.getByRole('button', { name: 'Create link' }),
      ).toBeEnabled();

      // Возврат на «Сцены»: отозванная ссылка не воскресает, блок на месте.
      await page.getByTestId('tab-scenes').click();
      await expect(page.getByTestId('scene-editor')).toBeVisible();
      await expect(box).toHaveAttribute('data-state', 'none');
      await expect(page.getByTestId('display-link-url')).toHaveCount(0);
      await expect(
        box.getByRole('button', { name: 'Create link' }),
      ).toBeVisible();
      expect(newUrl).not.toBe(oldUrl);
    },
  );

  test(
    'desktop: мастер на демо-столе — блок виден на всех вкладках',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');
      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}?tab=overview`);

      const box = page.getByTestId('display-link-box');
      await expect(box).toBeVisible();
      for (const tab of GM_TABS) {
        await page.getByTestId(`tab-${tab}`).click();
        await expect(box, `блок на вкладке ${tab}`).toBeVisible();
        await expect(box).toHaveAttribute('data-audience', 'gm');
        // В демо-столе ссылка не выпущена: мастеру доступен выпуск.
        await expect(
          box.getByRole('button', { name: 'Create link' }),
        ).toBeEnabled();
        await expect(page.getByTestId('display-link-url')).toHaveCount(0);
      }
    },
  );

  test(
    'desktop: игрок — активная ссылка на всех вкладках, без управления',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const display = getDisplayParty();
      test.skip(!display, 'нет демо-стола (нужен data-dir)');
      await prepare(context, { account: 'displayPlayer', language: 'en' });
      await openApp(page, `/tables/${display!.id}?tab=overview`);

      const box = page.getByTestId('display-link-box');
      await expect(box).toBeVisible();
      for (const tab of PLAYER_TABS) {
        await page.getByTestId(`tab-${tab}`).click();
        await expect(
          page.locator('[role="tabpanel"][data-state="active"]'),
        ).toBeVisible();
        await expect(box, `блок на вкладке ${tab}`).toBeVisible();
        await expect(box).toHaveAttribute('data-audience', 'player');
        await expect(box).toHaveAttribute('data-state', 'active');
        await expect(page.getByTestId('display-link-url')).toBeVisible();
        await expect(
          box.getByRole('button', { name: 'Copy link' }),
        ).toBeEnabled();
        await expect(
          box.getByRole('link', { name: 'Open screen' }),
        ).toBeVisible();
        // У игрока нет управления ссылкой ни на одной вкладке.
        await expect(
          box.getByRole('button', { name: 'Create link' }),
        ).toHaveCount(0);
        await expect(
          box.getByRole('button', { name: 'Reissue link' }),
        ).toHaveCount(0);
        await expect(box.getByRole('button', { name: 'Revoke' })).toHaveCount(
          0,
        );
        // Вкладки мастера игроку по-прежнему недоступны.
        await expect(page.getByTestId('tab-notes')).toHaveCount(0);
        await expect(page.getByTestId('tab-settings')).toHaveCount(0);
      }

      await page.getByTestId('tab-overview').click();
      await expect(page.getByTestId('roster-card').first()).toBeVisible();
      await expectNoRawI18nKeys(page, 'экран стола игрока на «Обзоре» (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'экран стола игрока: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'table-player-display-link-overview-en.png', {
        mask: [page.getByTestId('display-link-url')],
        maskColor: '#e2e2e6',
      });
    },
  );
});
