import { expect, test } from '@playwright/test';

import { GAME_THEME_STORAGE_KEY } from '@/lib/game-theme';

import {
  getState,
  openApp,
  prepare,
  screenshotPage,
  sheetPath,
} from './helpers';

/**
 * Host-темы: dashboard и переключатель. Темы листов конкретных редакций
 * снимаются в их плагинах (`tests/visual/themes.visual.spec.ts`), потому что
 * палитра и вёрстка листа — знание игры, а не хоста.
 */
test.describe('темы', () => {
  test(
    'оформление игр — выключено по умолчанию и включается в настройках',
    { tag: '@fast' },
    async ({ page, context }) => {
      const state = getState();
      await prepare(context, { gameTheme: false });

      // Дашборд без акцента редакции: атрибут рисует и рамку, и полосу
      // слева, поэтому при выключенном оформлении его не должно быть вовсе —
      // иначе цвета берутся из неопределённой `--card-accent` и карточка чернеет.
      await openApp(page, '/');
      await expect(page.getByTestId('character-card').first()).toBeVisible();
      await expect(page.locator('[data-card-accent]')).toHaveCount(0);

      // Лист: обёртки темы игры тоже нет.
      await openApp(page, sheetPath(state.dndId));
      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
      await expect(page.locator('[data-system]')).toHaveCount(0);

      // После включения глобальной настройки акцент и тема возвращаются.
      await page.evaluate(
        (key) => localStorage.setItem(key, '1'),
        GAME_THEME_STORAGE_KEY,
      );
      await openApp(page, '/');
      await expect(page.locator('[data-card-accent]').first()).toBeVisible();
      await openApp(page, sheetPath(state.dndId));
      await expect(page.locator('[data-system]')).toHaveCount(1);
    },
  );

  test('dashboard — тёмная тема (en)', async ({ page, context }) => {
    await prepare(context, { theme: 'dark' });
    await openApp(page, '/');

    await expect(
      page.getByRole('heading', { name: 'Existing Characters' }),
    ).toBeVisible();
    await screenshotPage(page, 'dashboard-dark-en.png');
  });

  test('dashboard — тёмная тема (ru)', async ({ page, context }) => {
    await prepare(context, { theme: 'dark', language: 'ru' });
    await openApp(page, '/');

    await expect(
      page.getByRole('heading', { name: 'Существующие персонажи' }),
    ).toBeVisible();
    await screenshotPage(page, 'dashboard-dark-ru.png');
  });

  test(
    'dashboard — тёплая тема (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { theme: 'warm' });
      await openApp(page, '/');

      await expect(
        page.getByRole('heading', { name: 'Existing Characters' }),
      ).toBeVisible();
      await screenshotPage(page, 'dashboard-warm-en.png');
    },
  );

  test(
    'тёплая тема — в шапке иконка кофе, а не солнце',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { theme: 'warm' });
      await openApp(page, '/');
      const toggle = page.getByRole('button', { name: /toggle theme/i });
      await expect(toggle.locator('.lucide-coffee')).toHaveCSS('scale', '1');
      await expect(toggle.locator('.lucide-sun')).toHaveCSS('scale', '0');
      await expect(toggle.locator('.lucide-moon')).toHaveCSS('scale', '0');
    },
  );

  test(
    'переключатель темы — все варианты (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');

      await page.getByRole('button', { name: /toggle theme/i }).click();
      const menu = page.getByRole('menu');
      await expect(
        menu.getByRole('menuitem', { name: 'Light', exact: true }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Dark', exact: true }),
      ).toBeVisible();
      await expect(
        menu.getByRole('menuitem', { name: 'Light (Warm)', exact: true }),
      ).toBeVisible();

      await screenshotPage(page, 'theme-switcher-en.png');
    },
  );
});
