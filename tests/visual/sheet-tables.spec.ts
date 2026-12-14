import { expect, test } from '@playwright/test';

import {
  expectViewMode,
  getState,
  openApp,
  prepare,
  screenshotPage,
  sheetPath,
} from './helpers';

/**
 * ─── LANDMARK: SHEET TABLES ───────────────────────────────────────────────
 * «Столы (N)» в шапке листа: владелец видит все свои столы, где привязан
 * лист, и предупреждение multi-table. Привязка здесь не выполняется — это
 * навигация; attach живёт в столе.
 */
test.describe('лист ↔ столы', { tag: '@desktop' }, () => {
  test(
    'попап «Столы (N)» и multi-table warning',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, sheetPath(getState().dndId));
      // Лист владельца под попапом — в просмотре: эталон фиксирует новый вид.
      await expectViewMode(page);

      const button = page.getByTestId('tables-button');
      await expect(button).toBeVisible();
      // Фикстура привязывает лист к двум активным столам и двум архивным:
      // попап показывает все столы листа, а архивные строки помечены бейджем.
      await expect(button).toContainText('Tables (4)');

      await button.click();
      const warning = page.getByTestId('multi-table-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('HP, inventory and notes are shared');
      await expect(page.getByTestId('character-table-link')).toHaveCount(4);
      await expect(
        page.getByTestId('character-table-link').filter({
          hasText: 'The Glass Canyon',
        }),
      ).toHaveAttribute('href', `/tables/${parties!.gmId}`);

      // Вход по коду доступен прямо из попапа листа.
      await expect(page.getByTestId('sheet-join-by-code')).toBeVisible();
      await page.getByTestId('sheet-join-by-code').click();
      await expect(page.getByTestId('join-by-code-dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('join-by-code-dialog')).toHaveCount(0);

      await screenshotPage(page, 'table-sheet-links-en.png');
    },
  );
});
