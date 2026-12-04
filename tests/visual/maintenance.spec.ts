import { expect, test } from '@playwright/test';

import { openApp, screenshotPage } from './helpers';

/**
 * `/maintenance`: во время обслуживания страница не должна редиректить (иначе
 * снимок невозможен), показывает статус и кнопку проверки; после `200`
 * возвращает на главную.
 */
const MAINTENANCE_BODY = {
  status: 503,
  contentType: 'application/json',
  body: JSON.stringify({
    error: 'The site is under maintenance.',
    reason: 'maintenance',
  }),
};

test('maintenance: экран, статус и кнопка проверки', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill(MAINTENANCE_BODY));
  await openApp(page, '/maintenance');

  await expect(
    page.getByRole('heading', { name: 'Down for maintenance' }),
  ).toBeVisible();
  await expect(page.getByTestId('maintenance-status')).toContainText(
    'Still under maintenance',
  );
  await expect(
    page.getByRole('button', { name: 'Check status' }),
  ).toBeVisible();

  await screenshotPage(page, 'maintenance-en.png');
});

test('maintenance: готовность возвращает на главную', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok' }),
    }),
  );
  await page.goto('/maintenance', { waitUntil: 'domcontentloaded' });
  await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });
  await expect(page).toHaveURL(/\/$/);
});
