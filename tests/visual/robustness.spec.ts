import { expect, test } from '@playwright/test';

import {
  expectNoRawI18nKeys,
  getState,
  openApp,
  prepare,
  sheetPath,
} from './helpers';

/**
 * ─── LANDMARK: RESILIENCE UI ──────────────────────────────────────────────
 * Сбой загрузки не должен превращаться в вечный индикатор загрузки
 * (именно так выглядел упавший прокси: HTML есть, данные 200, а клиент
 * завис). Проверяем два состояния:
 *   • неизвестный/удалённый id → «Персонаж не найден» + выход на главную;
 *   • GET /api/characters упал → экран ошибки с «Повторить», после повтора
 *     данные появляются.
 */

test.describe('устойчивость загрузки', () => {
  test('неизвестный маршрут — брендированная 404, а не заглушка Next', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'ru', authenticated: false });
    const response = await page.goto('/no-such-route-for-error-page-test', {
      waitUntil: 'domcontentloaded',
    });
    expect(response?.status()).toBe(404);
    await openApp(page, '/no-such-route-for-error-page-test');

    const state = page.getByTestId('not-found-page');
    await expect(state).toBeVisible();
    await expect(
      page.getByText('Страница не найдена', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('HTTP 404', { exact: true })).toBeVisible();
    await expectNoRawI18nKeys(page, 'not-found-page (ru)');
  });

  test('несуществующая статья документации — 404 с брендированным экраном', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'ru', authenticated: false });
    const response = await page.goto('/docs/no-such-page', {
      waitUntil: 'domcontentloaded',
    });
    expect(response?.status()).toBe(404);

    // Экран рендерится на клиенте: статус отдаёт сервер, разметку — гидратация.
    const state = page.getByTestId('not-found-page');
    await expect(state).toBeVisible();
    await expect(
      page.getByText('Страница не найдена', { exact: true }),
    ).toBeVisible();
  });

  test('/error/404 — настоящий 404, /error/403 — информационная 200', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'en', authenticated: false });

    const notFound = await page.goto('/error/404', {
      waitUntil: 'domcontentloaded',
    });
    expect(notFound?.status()).toBe(404);
    await expect(page.getByTestId('not-found-page')).toBeVisible();

    const info = await page.goto('/error/403', {
      waitUntil: 'domcontentloaded',
    });
    expect(info?.status()).toBe(200);
    await expect(page.getByTestId('error-page-403')).toBeVisible();
  });

  test('страница статуса объясняет 403 и даёт выход', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'en', authenticated: false });
    await openApp(page, '/error/403');

    const state = page.getByTestId('error-page-403');
    await expect(state).toBeVisible();
    await expect(
      page.getByText('Access denied', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('HTTP 403', { exact: true })).toBeVisible();
    await expect(
      state.getByRole('link', { name: 'Back to Dashboard' }),
    ).toBeVisible();
    await expectNoRawI18nKeys(page, 'error-page-403 (en)');
  });

  test('401 предлагает вход, а не «Повторить»', async ({ page, context }) => {
    await prepare(context, { language: 'en', authenticated: false });
    await openApp(page, '/error/401');

    const state = page.getByTestId('error-page-401');
    await expect(state).toBeVisible();
    await expect(state.getByRole('link', { name: 'Sign In' })).toBeVisible();
    await expect(state.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  });

  test('неизвестный id листа — экран «не найден», а не спиннер (ru)', async ({
    page,
    context,
  }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, sheetPath('this-character-does-not-exist'));

    const state = page.getByTestId('sheet-not-found');
    await expect(state).toBeVisible();
    await expect(
      state.getByText('Персонаж не найден', { exact: true }),
    ).toBeVisible();
    await expect(state.getByRole('link', { name: /Назад/ })).toBeVisible();
    await expectNoRawI18nKeys(page, 'sheet-not-found (ru)');
  });

  test('ошибка списка персонажей — «Повторить» возвращает данные (en)', async ({
    page,
    context,
  }) => {
    await prepare(context);
    // Рвём ВСЕ загрузки списка (дашборд просит `?view=summary`), пока не
    // нажали «Повторить»: иначе фоновое освежение (фокус/возврат на страницу)
    // успеет загрузить данные и экран ошибки схлопнется раньше проверки.
    let allowLoad = false;
    await page.route(
      (url) => url.pathname === '/api/characters',
      async (route) => {
        if (!allowLoad) {
          await route.abort('failed');
          return;
        }
        await route.continue();
      },
    );

    await openApp(page, '/');
    const errorState = page.getByTestId('characters-load-error');
    await expect(errorState).toBeVisible();
    await expect(
      errorState.getByText('Could not load characters', { exact: true }),
    ).toBeVisible();
    await expectNoRawI18nKeys(page, 'characters-load-error (en)');

    allowLoad = true;
    await errorState.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('Seraphina Vael')).toBeVisible();
    await expect(errorState).toHaveCount(0);
  });

  test('ошибка на листе — «Повторить» открывает лист (en)', async ({
    page,
    context,
  }) => {
    await prepare(context);
    let allowLoad = false;
    await page.route(
      (url) => url.pathname === '/api/characters',
      async (route) => {
        if (!allowLoad) {
          await route.abort('failed');
          return;
        }
        await route.continue();
      },
    );

    await openApp(page, sheetPath(getState().dndId));
    const errorState = page.getByTestId('sheet-load-error');
    await expect(errorState).toBeVisible();
    await expect(
      errorState.getByRole('button', { name: 'Retry' }),
    ).toBeVisible();

    allowLoad = true;
    await errorState.getByRole('button', { name: 'Retry' }).click();
    // Лист открылся: на телефоне шапка D&D больше не показывает имя (UI-45),
    // поэтому опираемся на корень листа, а имя проверяем на широких экранах.
    await expect(page.locator('.dnd-sheet')).toBeVisible();
    if (test.info().project.name !== 'mobile') {
      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
    }
  });
});
