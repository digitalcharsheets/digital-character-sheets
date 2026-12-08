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

/**
 * ─── LANDMARK: RESET PASSWORD FORM ────────────────────────────────────────
 * Форма запроса живёт на инстансе с включённой почтой; стенд её выключает,
 * поэтому статус подменяем маршрутом. Разметка обязана совпадать с входом:
 * марка, подпись «Username or Email» с иконкой, поле `h-10` и возврат
 * ссылкой, а не второй большой кнопкой.
 */
test(
  'reset-password — форма запроса в стиле входа (en)',
  { tag: '@desktop' },
  async ({ page }) => {
    await page.route('**/api/auth/email/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: true, available: true }),
      });
    });

    await openApp(page, '/reset-password');
    await expect(
      page.getByRole('heading', { name: 'Reset password' }),
    ).toBeVisible();
    await expect(page.getByLabel('Username or Email')).toBeVisible();
    await expect(page.getByLabel('Username or Email')).toHaveAttribute(
      'placeholder',
      'you@example.com or username',
    );
    await expect(
      page.getByRole('button', { name: 'Send reset link' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('link', { name: 'Back to sign-in' }),
    ).toBeVisible();
    await screenshotPage(page, 'reset-password-form-en.png');
  },
);
