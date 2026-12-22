import { expect, test } from '@playwright/test';

import {
  connectBaseUrl,
  openApp,
  prepare,
  screenshotPage,
  servedUrl,
} from './helpers';

/**
 * ─── LANDMARK: CONNECT PAGE (/connect) ─────────────────────────────────────
 * Страница подключения в LAN/private: QR на LAN-адрес, текстовая ссылка, шаги
 * и предупреждение. `DCS_CONNECT_URL` задаёт visual.sh
 * (192.168.1.20:3000), иначе QR и ссылка зависели бы от IP/порта стенда и
 * эталоны плавали.
 *
 * В публичном HTTPS страница закрыта (404); снимки снимаются с отдельного
 * LAN-сервера визуального прогона (`DCS_VISUAL_LAN_BASE_URL`).
 */
const CONNECT_URL = 'http://192.168.1.20:3000';

test.describe('подключение /connect в публичном HTTPS', () => {
  test('страница закрыта (404) и не рендерит connect-page', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });

    const response = await page.goto(servedUrl('/connect'), {
      waitUntil: 'domcontentloaded',
    });

    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('connect-page')).toHaveCount(0);
  });
});

test.describe('подключение /connect (LAN)', () => {
  test.beforeEach(() => {
    test.skip(
      !connectBaseUrl(),
      'нет LAN-сервера (DCS_VISUAL_LAN_BASE_URL): режим --base-url против публичного инстанса',
    );
  });

  test('connect гидратируется: Sign In и версия в футере', async ({
    page,
    context,
  }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    // Гидратация обязательна и для force-dynamic `/connect`: иначе шапка
    // остаётся skeleton, в подвале нет версии, а `/api/version` не зовётся.
    // Регрессия — рассинхрон deploymentId сборки и рантайма (см.
    // tests/unit/visual-deployment-id.test.ts).
    await expect(
      page.getByRole('link', { name: 'Sign In', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('site-footer-version')).toContainText(
      '0.0.0-test',
    );
    await expect(page.getByTestId('site-footer-version')).toHaveAttribute(
      'title',
      /0000000/,
    );
  });

  test('connect — en', async ({ page, context }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    await expect(page.getByTestId('connect-url')).toHaveText(CONNECT_URL);
    await expect(page.getByTestId('connect-qr')).toBeVisible();
    await screenshotPage(page, 'connect-en.png');
  });

  test('connect — ru', async ({ page, context }) => {
    await prepare(context, { authenticated: false, language: 'ru' });
    await openApp(page, '/connect');
    await expect(
      page.getByRole('heading', { name: 'Подключение с телефона' }),
    ).toBeVisible();
    await expect(page.getByTestId('connect-url')).toHaveText(CONNECT_URL);
    // «Wi-Fi» согласовано как сеть: предупреждение и первый шаг без
    // «в общедоступной Wi-Fi» / «к той же Wi-Fi».
    await expect(page.getByTestId('connect-warning')).toContainText(
      'в общедоступных Wi-Fi-сетях',
    );
    await expect(page.getByTestId('connect-step-1')).toContainText(
      'Подключитесь к той же Wi-Fi-сети',
    );
    await screenshotPage(page, 'connect-ru.png');
  });

  test('connect — тёмная тема (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false, theme: 'dark' });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    // Ссылка не `text-primary` (2.78:1 на карточке в dark), а мягкий
    // primary-foreground; контраст токенов стережёт theme-contrast.test.ts.
    await expect(page.getByTestId('connect-url')).toHaveClass(
      /text-primary-soft-foreground/,
    );
    await screenshotPage(page, 'connect-dark-en.png');
  });

  test('connect — тёплая тема (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false, theme: 'warm' });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    await screenshotPage(page, 'connect-warm-en.png');
  });
});
