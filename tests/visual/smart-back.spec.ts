import { expect, test, type Page } from '@playwright/test';

import { openApp, prepare } from './helpers';

/** Контракт sessionStorage: версия ключа — часть поведения трейла. */
const TRAIL_STORAGE_KEY = 'dcs.nav.trail.v1';

/**
 * Умная кнопка «назад»: видимость выводится из трейла вкладки, а не из пропса
 * страницы. Сценарии повторяют постановку: на главной стрелки нет, на своём
 * листе после главной — тоже, в истории листа — есть; в админке после входа
 * её нет, после переключения вкладки — есть.
 *
 * Ждём не «пропажу» ссылки, а запись текущего места в sessionStorage: только
 * тогда эффект-наблюдатель отработал и отсутствие стрелки что-то доказывает.
 */

async function readTrail(page: Page): Promise<string[]> {
  return page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  }, TRAIL_STORAGE_KEY);
}

async function waitForTrail(page: Page, expected: string): Promise<void> {
  await expect.poll(async () => (await readTrail(page)).at(-1)).toBe(expected);
}

const backLink = (page: Page) =>
  page.getByRole('link', { name: 'Back', exact: true });

test.describe('умная кнопка назад', () => {
  test(
    'лист и история: стрелка только вне главной',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');

      await waitForTrail(page, '/');
      await expect(backLink(page)).toHaveCount(0);

      await page
        .getByTestId('character-card')
        .first()
        .getByRole('link', { name: 'View Sheet' })
        .click();
      await page.waitForURL((url) => url.pathname.startsWith('/character/'));
      const sheetHref = new URL(page.url()).pathname;

      // Пришли с главной: цель стрелки совпала бы с логотипом.
      await waitForTrail(page, sheetHref);
      await expect(backLink(page)).toHaveCount(0);

      await page.getByTestId('history-button').click();
      await page.waitForURL((url) => url.pathname.endsWith('/history'));
      const historyHref = new URL(page.url()).pathname;
      await waitForTrail(page, historyHref);

      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // F5 не теряет трейл: за это отвечает sessionStorage, а не память React.
      await page.reload();
      await waitForTrail(page, historyHref);
      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);

      // Возврат: на листе истории больше нет — предыдущая точка главная.
      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === sheetHref);
      await waitForTrail(page, sheetHref);
      await expect(backLink(page)).toHaveCount(0);

      // Холодный вход: трейл пуст, цель даёт родительский маршрут.
      await page.evaluate(
        (key) => window.sessionStorage.removeItem(key),
        TRAIL_STORAGE_KEY,
      );
      await page.goto(historyHref);
      await waitForTrail(page, historyHref);
      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', sheetHref);
    },
  );

  test(
    'вкладки админки: стрелка появляется после переключения',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'admin' });
      await openApp(page, '/admin');

      await waitForTrail(page, '/admin');
      await expect(backLink(page)).toHaveCount(0);

      await page
        .getByRole('navigation', { name: 'Administration' })
        .getByRole('link', { name: 'Users', exact: true })
        .click();
      await page.waitForURL((url) => url.pathname === '/admin/users');
      await waitForTrail(page, '/admin/users');

      await expect(backLink(page)).toBeVisible();
      await expect(backLink(page)).toHaveAttribute('href', '/admin');

      await backLink(page).click();
      await page.waitForURL((url) => url.pathname === '/admin');
      await waitForTrail(page, '/admin');
      await expect(backLink(page)).toHaveCount(0);
    },
  );
});
