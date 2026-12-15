import { expect, test } from '@playwright/test';

import { openApp, prepare, screenshotPage } from './helpers';

/**
 * ─── LANDMARK: CONNECT PAGE (/connect) ─────────────────────────────────────
 * Публичная страница подключения: QR на LAN-адрес, текстовая ссылка, шаги и
 * предупреждение. `DCS_CONNECT_URL` задаёт visual.sh (192.168.1.20:3000),
 * иначе QR и ссылка зависели бы от IP/порта стенда и эталоны плавали.
 */
const CONNECT_URL = 'http://192.168.1.20:3000';

test.describe('подключение /connect', () => {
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
    await screenshotPage(page, 'connect-ru.png');
  });

  test('connect — тёмная тема (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false, theme: 'dark' });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    await screenshotPage(page, 'connect-dark-en.png');
  });

  test('connect — тёплая тема (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false, theme: 'warm' });
    await openApp(page, '/connect');
    await expect(page.getByTestId('connect-page')).toBeVisible();
    await screenshotPage(page, 'connect-warm-en.png');
  });
});
