import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  expectNoHorizontalOverflow,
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

/**
 * Таблица пользователей на планшете должна целиком помещаться в карточку:
 * все три действия строки (включая удаление) видны без горизонтального скролла.
 * Даты (`Created`/`Last login`) на этой ширине скрыты — иначе они вытесняют
 * Actions за край таблицы.
 */
async function expectAdminActionsVisible(
  page: Page,
  expectedRows: number,
): Promise<void> {
  const rows = page.getByTestId('admin-user-row');
  await expect(rows).toHaveCount(expectedRows);

  const table = page
    .locator('table')
    .filter({ has: page.getByTestId('admin-user-row') });
  await expect(table).toBeVisible();
  // Таблица ниже первого экрана: без прокрутки toBeInViewport врёт.
  await table.scrollIntoViewIfNeeded();

  const overflow = await table.evaluate((element) => {
    const scroller = element.parentElement as HTMLElement;
    return {
      scroll: scroller.scrollWidth - scroller.clientWidth,
      right: scroller.getBoundingClientRect().right,
    };
  });
  expect(
    overflow.scroll,
    'таблица пользователей: горизонтальный скролл',
  ).toBeLessThanOrEqual(1);

  for (const row of await rows.all()) {
    const actions = row.locator('td').last().getByRole('button');
    await expect(actions).toHaveCount(3);
    // Третья кнопка — удаление (Trash2): destructive-токен и доступное имя.
    const deleteButton = actions.last();
    await expect(deleteButton).toHaveAccessibleName(/.+/);
    await expect(deleteButton).toHaveClass(/text-destructive-soft-foreground/);
    for (const action of await actions.all()) {
      await expect(action).toBeVisible();
      await expect(action).toHaveAccessibleName(/.+/);
      await expect(action).toBeInViewport();
      const box = await action.boundingBox();
      expect(box, 'действие строки: геометрия').not.toBeNull();
      expect(
        box!.x + box!.width,
        'действие строки: не обрезано краем таблицы',
      ).toBeLessThanOrEqual(overflow.right + 1);
    }
  }
}

/** Подписи колонок таблицы пользователей для языка сценария. */
const ADMIN_COLUMN_LABELS = {
  en: {
    visible: ['User', 'Role', 'Status', 'Sheets', 'Actions'],
    hidden: ['Created', 'Last login'],
  },
  ru: {
    visible: ['Пользователь', 'Роль', 'Статус', 'Листы', 'Действия'],
    hidden: ['Создан', 'Вход'],
  },
} as const;

/**
 * На планшете (ниже xl) основные колонки и действия видны, а даты скрыты —
 * иначе они вытесняют Actions за край таблицы.
 */
async function expectAdminTableColumns(
  page: Page,
  language: 'en' | 'ru',
): Promise<void> {
  const labels = ADMIN_COLUMN_LABELS[language];
  for (const name of labels.visible) {
    await expect(page.getByRole('columnheader', { name })).toBeVisible();
  }
  for (const name of labels.hidden) {
    await expect(page.getByRole('columnheader', { name })).toHaveCount(0);
  }
}

/**
 * Открыть /admin/users под служебным админом, отфильтровать visual-admin-*
 * (четыре строки и стабильные счётчики, независимые от числа воркеров) и
 * проверить действия строки и колонки, доступные на ширине планшета.
 */
async function openAdminUsersTable(
  page: Page,
  context: BrowserContext,
  language: 'en' | 'ru',
): Promise<void> {
  await prepare(context, { account: 'admin', language });
  await openApp(page, '/admin/users');
  await page.getByTestId('admin-search').fill('visual-admin-');
  await expect(page.getByTestId('admin-user-row')).toHaveCount(4);
  await expectAdminActionsVisible(page, 4);
  await expectAdminTableColumns(page, language);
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

  test(
    'showcase — гостевая витрина',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false, theme: 'light' });
      await openApp(page, '/showcase');
      await expect(
        page.getByRole('heading', {
          name: 'Digital Character Sheets',
          level: 1,
        }),
      ).toBeVisible();
      await expect(page.getByText('Self-hosted · open source')).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Features' }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoRawI18nKeys(page, 'showcase');
      await screenshotPage(page, 'showcase-en.png');
    },
  );

  test(
    'demo — расширенный лендинг',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false, theme: 'light' });
      await openApp(page, '/demo');
      await expect(
        page.getByRole('heading', { name: 'Try Before You Commit' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'More than character sheets' }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoRawI18nKeys(page, 'demo');
      await screenshotPage(page, 'demo-en.png');
    },
  );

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

    await openAdminUsersTable(page, context, 'en');
    await scrollPageTop(page);
    await screenshotPage(page, 'admin-en.png');
  });

  test('admin — ru', { tag: '@fast' }, async ({ page, context }) => {
    test.skip(
      !readAdminState(),
      'нет админского аккаунта в .visual-state.json',
    );

    await openAdminUsersTable(page, context, 'ru');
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
    'стол мастера: шапка и «Сцены» на 768–834 (ru) — без переполнения',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');
      await prepare(context, { language: 'ru' });

      for (const width of [768, 820, 834]) {
        await page.setViewportSize({ width, height: 1180 });
        await openApp(page, `/tables/${parties!.gmId}?tab=scenes&legacy=1`);
        await expect(
          page.getByTestId('table-run'),
          'шапка стола со действиями мастера видна',
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);

        // Заголовок не сжат в узкую колонку: eyebrow в одну строку, h1 широкий.
        const title = page.getByRole('heading', { level: 1 }).first();
        const titleBox = await title.boundingBox();
        expect(titleBox, 'h1 имеет геометрию').not.toBeNull();
        expect(
          titleBox!.width,
          `h1 не сжат в колонку (${width})`,
        ).toBeGreaterThan(150);
        const eyebrow = title.locator('xpath=..').locator('p').first();
        const eyebrowBox = await eyebrow.boundingBox();
        expect(eyebrowBox, 'eyebrow имеет геометрию').not.toBeNull();
        expect(
          eyebrowBox!.height,
          `eyebrow в одну-две строки (${width})`,
        ).toBeLessThan(48);

        // Все четыре кнопки мастера видны и не выходят за правый край.
        const buttons = [
          'table-run',
          'table-record-session',
          'table-edit',
          'table-invite',
        ];
        let actionsTop = Infinity;
        for (const testId of buttons) {
          const button = page.getByTestId(testId);
          await expect(button, `${testId} видна (${width})`).toBeVisible();
          const box = await button.boundingBox();
          expect(box, `${testId}: геометрия (${width})`).not.toBeNull();
          expect(
            box!.x,
            `${testId}: левый край (${width})`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            box!.x + box!.width,
            `${testId}: правый край в пределах экрана (${width})`,
          ).toBeLessThanOrEqual(width + 1);
          actionsTop = Math.min(actionsTop, box!.y);
        }
        expect(
          actionsTop,
          `кнопки не наезжают на заголовок (${width})`,
        ).toBeGreaterThanOrEqual(eyebrowBox!.y + eyebrowBox!.height - 1);

        const shot = {
          768: 'table-scenes-768-ru.png',
          820: 'table-scenes-820-ru.png',
          834: 'table-scenes-834-ru.png',
        }[width]!;
        await screenshotPage(page, shot);
      }
    },
  );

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

    // 768×1024: семь колонок не влезали, Actions уезжали за кадр. После
    // скрытия дат все действия и подписи должны быть видны без скролла.
    await openAdminUsersTable(page, context, 'en');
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
