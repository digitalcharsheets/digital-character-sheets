import { expect, test } from '@playwright/test';

import { openApp, prepare, screenshotPage } from './helpers';

/**
 * Страница /reset-password без токена. В визуальном стенде почта выключена,
 * поэтому видна форма запроса с честным статусом «недоступно на инстансе».
 */
test.beforeEach(async ({ context }) => {
  await prepare(context, { account: 'worker', theme: 'light', language: 'en' });
});

test('reset-password — запрос без токена (en)', async ({ page }) => {
  await openApp(page, '/reset-password');
  await expect(page.getByText('Reset password').first()).toBeVisible();
  await expect(
    page.getByText('Password reset by email is unavailable on this instance.'),
  ).toBeVisible();
  await screenshotPage(page, 'reset-password-en.png');
});
