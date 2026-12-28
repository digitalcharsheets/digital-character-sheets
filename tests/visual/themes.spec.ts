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

      // Лист: обёртки темы игры тоже нет. На телефоне шапка D&D скрывает имя
      // (UI-45), поэтому опора — корень листа, а имя проверяем там, где оно
      // видно.
      await openApp(page, sheetPath(state.dndId));
      await expect(page.locator('.dnd-sheet')).toBeVisible();
      if (test.info().project.name !== 'mobile') {
        await expect(
          page.getByRole('heading', { name: 'Seraphina Vael' }),
        ).toBeVisible();
      }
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

  /*
    Акцент стола — тот же механизм `data-card-accent`, что у листа, но флаг
    считается на странице `/tables`. Без флага оформления игр атрибута быть не
    должно (карточка нейтральная), с флагом — появляется. Скриншоты `tables-*`
    снимаются с включённым по умолчанию оформлением, поэтому «нейтральный»
    случай проверяем утверждением, а не эталоном.
  */
  test(
    'акцент редакции на /tables: без флага нейтрально, с флагом — есть',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context, { gameTheme: false });
      await openApp(page, '/tables');
      await expect(page.getByTestId('party-card').first()).toBeVisible();
      await expect(page.locator('[data-card-accent]')).toHaveCount(0);

      await page.evaluate(
        (key) => localStorage.setItem(key, '1'),
        GAME_THEME_STORAGE_KEY,
      );
      await openApp(page, '/tables');
      await expect(page.locator('[data-card-accent]').first()).toBeVisible();
    },
  );

  test('dashboard — тёмная тема (en)', async ({ page, context }) => {
    await prepare(context, { theme: 'dark' });
    await openApp(page, '/');

    await expect(page.getByRole('heading', { name: 'My Games' })).toBeVisible();
    await screenshotPage(page, 'dashboard-dark-en.png', {
      mask: [page.getByTestId('character-card')],
    });
  });

  test('dashboard — тёмная тема (ru)', async ({ page, context }) => {
    await prepare(context, { theme: 'dark', language: 'ru' });
    await openApp(page, '/');

    await expect(page.getByRole('heading', { name: 'Мои игры' })).toBeVisible();
    await screenshotPage(page, 'dashboard-dark-ru.png', {
      mask: [page.getByTestId('character-card')],
    });
  });

  test(
    'dashboard — тёплая тема (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { theme: 'warm' });
      await openApp(page, '/');

      await expect(
        page.getByRole('heading', { name: 'My Games' }),
      ).toBeVisible();
      await screenshotPage(page, 'dashboard-warm-en.png', {
        mask: [page.getByTestId('character-card')],
      });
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
    'без сохранённого выбора тема идёт за системой, ручной выбор её перекрывает',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { theme: null });
      await page.emulateMedia({ colorScheme: 'dark' });
      await openApp(page, '/');

      const html = page.locator('html');
      await expect(html).toHaveClass(/\bdark\b/);
      const toggle = page.getByRole('button', { name: /toggle theme/i });
      await expect(toggle.locator('.lucide-moon')).toHaveCSS('scale', '1');

      await toggle.click();
      await page
        .getByRole('menu')
        .getByRole('menuitem', { name: 'Light', exact: true })
        .click();
      await expect(html).toHaveClass(/\blight\b/);
      await expect(html).not.toHaveClass(/\bdark\b/);

      // Явный выбор хранится на устройстве и переживает навигацию, даже
      // если система продолжает требовать тёмную.
      await openApp(page, '/');
      await expect(html).toHaveClass(/\blight\b/);
      await expect(html).not.toHaveClass(/\bdark\b/);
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
      await expect(
        menu.getByRole('menuitem', { name: 'System', exact: true }),
      ).toBeVisible();

      await screenshotPage(page, 'theme-switcher-en.png', {
        mask: [page.getByTestId('character-card')],
      });
    },
  );
});
