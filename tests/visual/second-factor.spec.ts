import { expect, test } from '@playwright/test';

import {
  mockSecondFactorLogin,
  openApp,
  prepare,
  screenshotElement,
  screenshotPage,
  submitLoginPassword,
} from './helpers';

/**
 * ─── LANDMARK: SECOND FACTOR VISUAL SPEC ────────────────────────────────────
 * Карточка способов подтверждения в /settings и экран второй ступени входа.
 *
 * Вход по коду снимается на подменённых ответах API: настоящий вход потребовал
 * бы включённого email-OTP у worker-аккаунта и живого почтового канала, а
 * снимок должен зависеть только от вёрстки. Логика ручек проверяется
 * юнит-тестами, здесь — раскладка, тексты и состояния кнопок.
 */
test.beforeEach(async ({ context }) => {
  await prepare(context, { account: 'worker', theme: 'light', language: 'en' });
});

test('settings — карточка способов подтверждения (en)', async ({ page }) => {
  await openApp(page, '/settings?tab=security');
  const card = page.getByTestId('second-factor-card');
  await expect(card).toBeVisible();
  await expect(
    card.getByText('Confirmation methods', { exact: true }),
  ).toBeVisible();
  await expect(card.getByTestId('second-factor-email')).toBeVisible();
  // Почта на снимке выключена: карточка обязана это сказать, а не молчать.
  await expect(card.getByTestId('second-factor-mail-off')).toBeVisible();
  await screenshotElement(card, 'settings-second-factor-en.png');
});

test('login — выбор способа подтверждения (en)', async ({ page, context }) => {
  await mockSecondFactorLogin(context);
  await prepare(context, {
    authenticated: false,
    theme: 'light',
    language: 'en',
  });
  await openApp(page, '/login');
  await submitLoginPassword(page);
  await expect(page.getByTestId('two-factor-step')).toBeVisible();
  await screenshotPage(page, 'login-second-factor-choose-en.png');
});

test('login — код отправлен на почту (en)', async ({ page, context }) => {
  await mockSecondFactorLogin(context);
  await prepare(context, {
    authenticated: false,
    theme: 'light',
    language: 'en',
  });
  await openApp(page, '/login');
  await submitLoginPassword(page);
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByTestId('two-factor-sent')).toBeVisible();
  await screenshotPage(page, 'login-second-factor-email-en.png');
});
