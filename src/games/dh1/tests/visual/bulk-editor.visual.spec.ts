import { expect, test } from '@playwright/test';

import {
  openApp,
  prepare,
  screenshotPage,
} from '../../../../../tests/visual/helpers';

/** Вкладка DH Vitals в массовом редакторе; страница `/stats-editor` — host. */
test.describe('массовый редактор Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test(
    'stats-editor — вкладка DH Vitals (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/stats-editor');

      await page.getByRole('button', { name: /^Dark Heresy Vitals/ }).click();
      await expect(page.getByText('Max Wounds').first()).toBeVisible();

      // Обе редакции делят вкладку, но карточки называют редакцию: иначе
      // заголовки «Dark Heresy Vitals (n)» неразличимы (UI-44).
      await expect(
        page.getByText(/^Dark Heresy Vitals · 1st Edition \(\d+\)$/),
      ).toBeVisible();
      await expect(
        page.getByText(/^Dark Heresy Vitals · 2nd Edition \(\d+\)$/),
      ).toBeVisible();

      await screenshotPage(page, 'stats-editor-dh-vitals-en.png');
    },
  );

  test(
    'stats-editor — вкладка DH Vitals (ru)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, '/stats-editor');

      await page.getByRole('button', { name: /^Статы Dark Heresy/ }).click();
      await expect(page.getByText('Макс. ран').first()).toBeVisible();

      await expect(
        page.getByText(/^Статы Dark Heresy · 1-я редакция \(\d+\)$/),
      ).toBeVisible();
      await expect(
        page.getByText(/^Статы Dark Heresy · 2-я редакция \(\d+\)$/),
      ).toBeVisible();

      await screenshotPage(page, 'stats-editor-dh-vitals-ru.png');
    },
  );
});
