import { expect, test } from '@playwright/test';

import {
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

      const button = page.getByTestId('tables-button');
      await expect(button).toBeVisible();
      await expect(button).toContainText('Tables (2)');

      await button.click();
      const warning = page.getByTestId('multi-table-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('HP, inventory and notes are shared');
      await expect(page.getByTestId('character-table-link')).toHaveCount(2);
      await expect(
        page.getByTestId('character-table-link').filter({
          hasText: 'The Glass Canyon',
        }),
      ).toHaveAttribute('href', `/tables/${parties!.gmId}`);

      await screenshotPage(page, 'table-sheet-links-en.png');
    },
  );
});
