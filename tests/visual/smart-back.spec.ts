import { expect, test, type Page } from '@playwright/test';

import { openApp, prepare } from './helpers';

/** Контракт sessionStorage: версия ключа — часть поведения стека мест. */
const STACK_STORAGE_KEY = 'dcs.nav.places.v2';

/**
 * Умная кнопка «назад»: история браузера — источник истины. В тёплом
 * сценарии стрелка ведёт к предыдущему месту (как browser Back), на холодном
 * входе — к родителю (`parentRoute`) или явному `?from=`. Успешное создание
 * персонажа не оставляет мастер в истории, а 404/ошибки не становятся целью.
 *
 * Ждём не «пропажу» ссылки, а запись текущего места в стеке: только тогда
 * эффект-наблюдатель отработал и отсутствие стрелки что-то доказывает.
 */

async function readStack(
  page: Page,
): Promise<{ places: (string | null)[]; cursor: number }> {
  return page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return { places: [], cursor: -1 };
    const parsed = JSON.parse(raw) as {
      places?: unknown;
      cursor?: unknown;
    };
    return {
      places: Array.isArray(parsed.places)
        ? parsed.places.map((item) => (typeof item === 'string' ? item : null))
        : [],
      cursor: typeof parsed.cursor === 'number' ? parsed.cursor : -1,
    };
  }, STACK_STORAGE_KEY);
}

async function waitForCurrent(page: Page, expected: string): Promise<void> {
  await expect
    .poll(async () => {
      const stack = await readStack(page);
      return stack.places[stack.cursor] ?? null;
    })
    .toBe(expected);
}

const backLink = (page: Page) =>
  page.getByRole('link', { name: 'Back', exact: true });

/** Создание листа D&D через мастер; возвращает путь листа. */
async function createDndSheet(page: Page, name: string): Promise<string> {
  await page.getByTestId('create-game-dnd').click();
  await page.getByTestId('create-edition-dnd5e').click();
  await page.getByLabel('Character Name', { exact: true }).fill(name);
  await page.getByLabel('Class', { exact: true }).click();
  await page.getByRole('option', { name: 'Wizard', exact: true }).click();
  await page.getByRole('button', { name: 'Create Character' }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/character/'), {
    timeout: 30_000,
  });
  return new URL(page.url()).pathname;
}

/** Создание листа DH1 через мастер (плагин просит открыть заметки). */
async function createDh1Sheet(page: Page, name: string): Promise<string> {
  await page.getByTestId('create-game-darkHeresy').click();
  await page.getByTestId('create-edition-dh1').click();
  await page.getByLabel('Character Name', { exact: true }).fill(name);
  await page.getByLabel('Home World', { exact: true }).click();
  await page.getByRole('option', { name: 'Hive World', exact: true }).click();
  await page.getByLabel('Career Path', { exact: true }).click();
  await page.getByRole('option', { name: 'Adept', exact: true }).click();
  await page.getByLabel('Divination', { exact: true }).click();
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Create Character' }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/character/'), {
    timeout: 30_000,
  });
  return new URL(page.url()).pathname;
}

test.describe('умная кнопка назад', () => {
  test(
    'лист и история: стрелка совпадает с browser Back, reload не теряет стек',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');
      await waitForCurrent(page, '/');
      await expect(backLink(page)).toHaveCount(0);

      await page
        .getByTestId('character-card')
        .first()
        .getByRole('link', { name: 'View Sheet' })
        .click();
      await page.waitForURL((url) => url.pathname.startsWith('/character/'));
      const sheetHref = new URL(page.url()).pathname;

      // Пришли с дашборда: Back ведёт туда, откуда пришли, а не прячется.
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveAttribute('href', '/');

      await page.getByTestId('history-button').click();
      await page.waitForURL((url) => url.pathname.endsWith('/history'));
      const historyHref = new URL(page.url()).pathname;
      await waitForCurrent(page, historyHref);

      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // F5 не теряет стек: он в sessionStorage, а запись помнит dcsIdx.
      await page.reload();
      await waitForCurrent(page, historyHref);
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // Возврат: на листе стрелка снова ведёт на дашборд, а не в историю.
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === sheetHref);
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveAttribute('href', '/');

      // Холодный вход: истории нет, цель даёт родительский маршрут.
      await page.evaluate(
        (key) => window.sessionStorage.removeItem(key),
        STACK_STORAGE_KEY,
      );
      await page.goto(historyHref, { waitUntil: 'domcontentloaded' });
      await waitForCurrent(page, historyHref);
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // После холодного возврата по родителю стрелка не ведёт «вперёд».
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === sheetHref);
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveCount(0);
    },
  );

  test(
    'вкладки админки: стрелка появляется после переключения',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'admin' });
      await openApp(page, '/admin');

      await waitForCurrent(page, '/admin');
      await expect(backLink(page)).toHaveCount(0);

      await page
        .getByRole('navigation', { name: 'Administration' })
        .getByRole('link', { name: 'Users', exact: true })
        .click();
      await page.waitForURL((url) => url.pathname === '/admin/users');
      await waitForCurrent(page, '/admin/users');

      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', '/admin');

      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === '/admin');
      await waitForCurrent(page, '/admin');
      await expect(backLink(page)).toHaveCount(0);
    },
  );

  test(
    'настройки: история важнее ?from=, вкладки — шаги browser Back',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      // Дашборд → лист → настройки (чистый URL, без ?from=).
      await prepare(context);
      await openApp(page, '/');
      await page
        .getByTestId('character-card')
        .first()
        .getByRole('link', { name: 'View Sheet' })
        .click();
      await page.waitForURL((url) => url.pathname.startsWith('/character/'));
      const sheetHref = new URL(page.url()).pathname;
      await waitForCurrent(page, sheetHref);

      await page.getByRole('button', { name: /Open user menu/i }).click();
      await page
        .getByRole('menuitem', { name: 'Settings', exact: true })
        .click();
      await page.waitForURL((url) => url.pathname === '/settings');
      expect(new URL(page.url()).search, 'URL настроек без ?from=').toBe('');
      await waitForCurrent(page, '/settings');
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // Вкладка — отдельный шаг: стрелка и browser Back ведут на прошлую.
      await page
        .getByRole('link', { name: 'Sign-in & security', exact: true })
        .click();
      await page.waitForURL(
        (url) => url.searchParams.get('tab') === 'security',
      );
      await waitForCurrent(page, '/settings?tab=security');
      await expect(backLink(page)).toHaveAttribute('href', '/settings');

      await backLink(page).click();
      await page.waitForURL(
        (url) => url.pathname === '/settings' && !url.search,
      );
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // Возврат на лист: стрелка снова на дашборд (а не в настройки).
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === sheetHref);
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveAttribute('href', '/');

      // Холодный deep link с ?from= использует явную цель.
      await page.goto(`/settings?from=${encodeURIComponent(sheetHref)}`, {
        waitUntil: 'domcontentloaded',
      });
      await waitForCurrent(
        page,
        `/settings?from=${encodeURIComponent(sheetHref)}`,
      );
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === sheetHref);
      await expect(backLink(page)).toHaveCount(0);

      // Холодный ?from=/ — явная цель на дашборд.
      await page.goto('/settings?from=%2F', { waitUntil: 'domcontentloaded' });
      await waitForCurrent(page, '/settings?from=%2F');
      await expect(backLink(page)).toHaveAttribute('href', '/');
    },
  );

  test(
    'join: своя кнопка вместо стрелки, холодный вход не оставляет петлю',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/join/ABCDEF');
      await expect(page.getByTestId('join-confirm')).toBeVisible();
      await expect(backLink(page)).toHaveCount(0);

      await page.getByRole('link', { name: 'Back to tables' }).click();
      await page.waitForURL((url) => url.pathname === '/tables');
      await waitForCurrent(page, '/tables');
      await expect(backLink(page)).toHaveCount(0);
    },
  );

  test(
    'создание D&D из дашборда: мастер выпадает из истории, Back ведёт домой',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');
      await waitForCurrent(page, '/');

      await page.getByTestId('create-character-tile').click();
      await page.waitForURL((url) => url.pathname === '/new');
      // У мастера свой Back в заголовке шага; стрелка шапки скрыта.
      await expect(backLink(page)).toHaveCount(0);

      const sheetHref = await createDndSheet(page, `Back Master ${Date.now()}`);
      expect(new URL(page.url()).search, 'лист после создания чистый').toBe('');
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveAttribute('href', '/');

      // Возврат на исходный дашборд; стрелки «вперёд» в историю мастера нет.
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === '/');
      await waitForCurrent(page, '/');
      await expect(backLink(page)).toHaveCount(0);
    },
  );

  test(
    'DH1 openNotes: заметки открываются один раз, ?panel не становится целью',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');
      await waitForCurrent(page, '/');
      await page.getByTestId('create-character-tile').click();
      await page.waitForURL((url) => url.pathname === '/new');

      const sheetHref = await createDh1Sheet(
        page,
        `Notes Master ${Date.now()}`,
      );
      // Плагин попросил открыть «Заметки» один раз.
      await expect(
        page.getByRole('heading', { name: 'Creation hints' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // ?panel=notes вычищен заменой и не остаётся местом/целью.
      await expect.poll(() => new URL(page.url()).search).toBe('');
      await waitForCurrent(page, sheetHref);
      await expect(backLink(page)).toHaveAttribute('href', '/');
    },
  );

  test(
    'холодный /new: после создания Back ведёт на дашборд',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/new');
      await expect(backLink(page)).toHaveCount(0);

      const sheetHref = await createDndSheet(page, `Cold Master ${Date.now()}`);
      // На холодном входе origin нет: мастер передаёт явный `/` как fallback.
      expect(new URL(page.url()).searchParams.get('from')).toBe('/');
      await waitForCurrent(page, `${sheetHref}?from=%2F`);
      await expect(backLink(page)).toHaveAttribute('href', '/');

      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === '/');
      await waitForCurrent(page, '/');
      await expect(backLink(page)).toHaveCount(0);
    },
  );

  test(
    '/new канонизирует неизвестные и скрытые игру/редакцию',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);

      // Неизвестная игра — шаг выбора игры, без мусора в адресе.
      await openApp(page, '/new?game=nope');
      await expect(page).toHaveURL(
        (url) => url.pathname === '/new' && !url.search,
      );

      // Неизвестная редакция — остаётся выбранная игра.
      await openApp(page, '/new?game=dnd&edition=nope');
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === '/new' &&
          url.searchParams.get('game') === 'dnd' &&
          !url.searchParams.has('edition'),
      );

      // Sandbox виден только тестерам/админам: обычному пользователю — шаг 1.
      await openApp(page, '/new?game=sandbox&edition=sandbox');
      await expect(page).toHaveURL(
        (url) => url.pathname === '/new' && !url.search,
      );
    },
  );

  test(
    '404 и /error/403: экран ошибки не место, холодный Back не мёртвый',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await page.goto('/this-route-does-not-exist', {
        waitUntil: 'domcontentloaded',
      });
      await expect(page.getByTestId('not-found-page')).toBeVisible();
      // 404 инвалидирует свою запись: она есть в стеке, но не является местом.
      await expect
        .poll(async () => (await readStack(page)).places[0] ?? null)
        .toBeNull();

      // Стрелки шапки и кнопки Back нет: истории приложения нет, а текущая
      // запись инвалидирована. Выход — Home.
      await expect(backLink(page)).toHaveCount(0);
      await expect(
        page.locator('main').getByRole('button', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator('main').getByRole('link', { name: 'Back to Dashboard' }),
      ).toBeVisible();

      // 404 → About: 404 не становится целью возврата.
      await page.getByRole('link', { name: 'About', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/about');
      await waitForCurrent(page, '/about');
      await expect(backLink(page)).toHaveCount(0);

      // Холодный /error/403 — тоже без мёртвого Back.
      await page.goto('/error/403', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('error-page-403')).toBeVisible();
      await expect(backLink(page)).toHaveCount(0);
      await expect(
        page.locator('main').getByRole('button', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator('main').getByRole('link', { name: 'Back to Dashboard' }),
      ).toBeVisible();
    },
  );
});
