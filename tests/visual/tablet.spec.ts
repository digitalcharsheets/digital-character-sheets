import { expect, test, type Page } from '@playwright/test';

import {
  expectNoRawI18nKeys,
  getState,
  mockSecondFactorLogin,
  openApp,
  openTables,
  prepare,
  screenshotPage,
  submitLoginPassword,
} from './helpers';
import { readAdminState, readGuestShare } from './state';

/**
 * ─── LANDMARK: HOST TABLET BASELINES ──────────────────────────────────────
 * Планшетные эталоны **хоста**: 1024x768 для дашборда, настроек, создания,
 * админки, архива и гостевой ссылки; 768x1024 — для экранов, у которых на
 * узком планшете меняется раскладка (дашборд, настройки, создание, админка,
 * архив, гостевая ссылка). Сценарии листов переехали в свои игры —
 * `src/games/<id>/tests/visual/*.visual.spec.ts` с тегом `@tablet` (проект
 * `tablet-games`), потому что раскладка и тема листа принадлежат редакции.
 *
 * Проект `tablet` ограничен этим файлом (`testMatch` в playwright.config.ts),
 * поэтому остальные host-спеки не порождают третий набор PNG.
 */

/** Вернуть страницу в начало: `fill` поля поиска прокручивает её вниз. */
async function scrollPageTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelector('main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  });
}

test.describe('планшет 1024x768', () => {
  test('dashboard — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/');
    await expect(
      page.getByRole('button', { name: 'Open menu' }),
    ).not.toBeVisible();
    await screenshotPage(page, 'dashboard-en.png');
  });

  test('dashboard — ru', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, '/');
    await screenshotPage(page, 'dashboard-ru.png');
  });

  test('tables — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openTables(page);
    await screenshotPage(page, 'tables-en.png');
  });

  test(
    'dashboard — первый вход',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'empty' });
      await openApp(page, '/');
      await expect(
        page.getByRole('heading', { name: 'Welcome', level: 1 }),
      ).toBeVisible();
      await screenshotPage(page, 'dashboard-welcome-en.png');
    },
  );

  test(
    'login — вторая ступень (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await mockSecondFactorLogin(context);
      await prepare(context, { authenticated: false });
      await openApp(page, '/login');
      await submitLoginPassword(page);
      await expect(page.getByTestId('two-factor-step')).toBeVisible();
      await screenshotPage(page, 'login-second-factor-choose-en.png');
    },
  );

  test('settings — en', { tag: '@fast' }, async ({ page, context }) => {
    // Логин виден на странице — снимаем под canonical-аккаунтом.
    await prepare(context, { account: 'canonical' });
    await openApp(page, '/settings');
    await expect(
      page.getByRole('heading', { name: 'Profile Settings' }),
    ).toBeVisible();
    await screenshotPage(page, 'settings-en.png');
  });

  test('new — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/new');
    await expect(
      page.getByRole('heading', { name: 'Create New Character', level: 1 }),
    ).toBeVisible();
    await screenshotPage(page, 'new-en.png');
  });

  test('new — ru', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, '/new');
    await expect(
      page.getByRole('heading', { name: 'Создать нового персонажа', level: 1 }),
    ).toBeVisible();
    await screenshotPage(page, 'new-ru.png');
  });

  test('connect — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/connect');
    await expect(
      page.getByRole('heading', { name: 'Connect from your phone' }),
    ).toBeVisible();
    await expect(page.getByTestId('connect-url')).toHaveText(
      'http://192.168.1.20:3000',
    );
    await screenshotPage(page, 'connect-en.png');
  });

  test('connect — ru', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { authenticated: false, language: 'ru' });
    await openApp(page, '/connect');
    await expect(
      page.getByRole('heading', { name: 'Подключение с телефона' }),
    ).toBeVisible();
    await screenshotPage(page, 'connect-ru.png');
  });

  test('admin — en', { tag: '@fast' }, async ({ page, context }) => {
    test.skip(
      !readAdminState(),
      'нет админского аккаунта в .visual-state.json',
    );

    await prepare(context, { account: 'admin' });
    await openApp(page, '/admin/users');
    // Фильтр оставляет только служебные visual-admin-*: три строки и
    // стабильные счётчики, независимые от числа воркеров.
    await page.getByTestId('admin-search').fill('visual-admin-');
    await expect(page.getByTestId('admin-user-row')).toHaveCount(3);
    await scrollPageTop(page);
    await screenshotPage(page, 'admin-en.png');
  });

  test('admin — ru', { tag: '@fast' }, async ({ page, context }) => {
    test.skip(
      !readAdminState(),
      'нет админского аккаунта в .visual-state.json',
    );

    await prepare(context, { account: 'admin', language: 'ru' });
    await openApp(page, '/admin/users');
    await page.getByTestId('admin-search').fill('visual-admin-');
    await expect(page.getByTestId('admin-user-row')).toHaveCount(3);
    await scrollPageTop(page);
    await screenshotPage(page, 'admin-ru.png');
  });

  test('archive — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/archive');
    await expect(page.getByTestId('archive-page')).toBeVisible();
    await expectNoRawI18nKeys(page, 'архив tablet (en)');
    await screenshotPage(page, 'archive-en.png');
  });

  test('archive — ru', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, '/archive');
    await expect(page.getByTestId('archive-page')).toBeVisible();
    await expectNoRawI18nKeys(page, 'архив tablet (ru)');
    await screenshotPage(page, 'archive-ru.png');
  });

  test('archive tables — en', { tag: '@fast' }, async ({ page, context }) => {
    const parties = getState().parties;
    test.skip(!parties, 'столы не посеяны: нет data-dir');

    await prepare(context);
    await openApp(page, '/archive?tab=tables');
    await expect(page.getByTestId('archive-tables')).toBeVisible();
    await expect(
      page.getByTestId(`archive-table-${parties!.archivedGmId}`),
    ).toBeVisible();
    await expectNoRawI18nKeys(page, 'архив столов tablet (en)');
    await screenshotPage(page, 'archive-tables-en.png');
  });

  test('share — en', { tag: '@fast' }, async ({ page, context }) => {
    const share = readGuestShare();
    test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');

    await prepare(context, { authenticated: false });
    await openApp(page, `/share/${share!.token}`);
    await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
    await expectNoRawI18nKeys(page, 'гостевая ссылка tablet (en)');
    await screenshotPage(page, 'share-sheet-en.png');
  });

  test('share — ru', { tag: '@fast' }, async ({ page, context }) => {
    const share = readGuestShare();
    test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');

    await prepare(context, { authenticated: false, language: 'ru' });
    await openApp(page, `/share/${share!.token}`);
    await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
    await expectNoRawI18nKeys(page, 'гостевая ссылка tablet (ru)');
    await screenshotPage(page, 'share-sheet-ru.png');
  });
});

/**
 * Узкий планшет 768x1024: та же полоса `tablet` (ниже 768 начинается
 * телефонный React-режим), но раскладка уже другая — шапка, сетки карточек
 * и формы в одну колонку. Снимки отличаются суффиксом `portrait`, иначе они
 * перезаписали бы альбомные эталоны того же проекта.
 */
test.describe('планшет 768x1024 (портрет)', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('dashboard — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/');
    await screenshotPage(page, 'dashboard-portrait-en.png');
  });

  test('tables — en (портрет)', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openTables(page);
    await screenshotPage(page, 'tables-portrait-en.png');
  });

  test(
    'dashboard — первый вход (портрет)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'empty' });
      await openApp(page, '/');
      await expect(
        page.getByRole('heading', { name: 'Welcome', level: 1 }),
      ).toBeVisible();
      await screenshotPage(page, 'dashboard-welcome-portrait-en.png');
    },
  );

  test('settings — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { account: 'canonical' });
    await openApp(page, '/settings');
    await expect(
      page.getByRole('heading', { name: 'Profile Settings' }),
    ).toBeVisible();
    await screenshotPage(page, 'settings-portrait-en.png');
  });

  test('new — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/new');
    await expect(
      page.getByRole('heading', { name: 'Create New Character', level: 1 }),
    ).toBeVisible();
    await screenshotPage(page, 'new-portrait-en.png');
  });

  test('admin — en', { tag: '@fast' }, async ({ page, context }) => {
    test.skip(
      !readAdminState(),
      'нет админского аккаунта в .visual-state.json',
    );

    await prepare(context, { account: 'admin' });
    await openApp(page, '/admin/users');
    await page.getByTestId('admin-search').fill('visual-admin-');
    await expect(page.getByTestId('admin-user-row')).toHaveCount(3);
    await scrollPageTop(page);
    await screenshotPage(page, 'admin-portrait-en.png');
  });

  test('archive — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/archive');
    await expect(page.getByTestId('archive-page')).toBeVisible();
    await screenshotPage(page, 'archive-portrait-en.png');
  });

  test('share — en', { tag: '@fast' }, async ({ page, context }) => {
    const share = readGuestShare();
    test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');

    await prepare(context, { authenticated: false });
    await openApp(page, `/share/${share!.token}`);
    await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
    await screenshotPage(page, 'share-sheet-portrait-en.png');
  });
});
