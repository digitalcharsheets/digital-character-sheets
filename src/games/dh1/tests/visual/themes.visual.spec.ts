import { expect, test } from '@playwright/test';

import {
  gameCharacterId,
  openApp,
  prepare,
  screenshotPage,
  sheetPath,
} from '../../../../../tests/visual/helpers';

/** Темы листа Dark Heresy 1e на desktop; dashboard остаётся host-сценарием. */
test.describe('темы листа Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test(
    'лист DH — тёмная тема (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { theme: 'dark' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expect(
        page.getByRole('heading', { name: 'Lucius Varn' }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-dark-en.png');
    },
  );

  test(
    'лист DH — тёплая тема (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { theme: 'warm' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expect(
        page.getByRole('heading', { name: 'Lucius Varn' }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-warm-en.png');
    },
  );
});

/**
 * ─── LANDMARK: THEMED OVERLAYS ─────────────────────────────────────────────
 * Radix рендерит окна и шторки в `document.body`, поэтому тема игры до них не
 * доходит сама: она задана атрибутом `data-system` на обёртке листа. Ядро
 * передаёт этот скоуп в портал через контекст, и контент получает те же
 * токены, что и лист. Шрифт заголовка включается классом `font-headline`,
 * который CSS-модуль редакции связывает со своим семейством.
 */
test.describe('темы оверлеев Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test(
    'шторка журнала заданий берёт палитру и шрифт игры',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { theme: 'dark' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await page.getByRole('button', { name: 'Quest Journal' }).click();
      const sheet = page.getByRole('dialog');
      await expect(sheet).toHaveAttribute('data-system', 'dh1');

      const vars = await sheet.evaluate((element) => {
        const scope = document.querySelector('[data-font-expected]');
        return {
          dialog: getComputedStyle(element)
            .getPropertyValue('--primary')
            .trim(),
          sheet: scope
            ? getComputedStyle(scope).getPropertyValue('--primary').trim()
            : '',
          host: getComputedStyle(document.documentElement)
            .getPropertyValue('--primary')
            .trim(),
        };
      });
      expect(vars.dialog, 'токены темы доходят до шторки').toBe(vars.sheet);
      expect(vars.dialog, 'это не палитра ядра').not.toBe(vars.host);
      await expect(
        sheet.getByRole('heading', { name: 'Quest Journal' }),
      ).toHaveCSS('font-family', /DHCormorant/);
    },
  );

  test(
    'диалог «Добавить ОП» берёт палитру и шрифт игры',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { theme: 'light' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await page.getByRole('button', { name: 'Add XP', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveAttribute('data-system', 'dh1');
      await expect(dialog.getByRole('heading', { name: 'Add XP' })).toHaveCSS(
        'font-family',
        /DHCormorant/,
      );
    },
  );
});
