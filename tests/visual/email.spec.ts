import { expect, test } from '@playwright/test';

import { openApp, prepare, screenshotElement, screenshotPage } from './helpers';

/**
 * ─── LANDMARK: EMAIL VISUAL SPEC ────────────────────────────────────────────
 * Карточка почты в /settings и страница подтверждения /verify-email.
 * Снимки детерминированы: worker-аккаунт без почтового адреса, светлая тема,
 * английский язык; токена в ссылке нет, поэтому страница показывает
 * «недействительная ссылка» без запросов к серверу.
 */
test.beforeEach(async ({ context }) => {
  await prepare(context, { account: 'worker', theme: 'light', language: 'en' });
});

test('settings — карточка почты (en)', async ({ page }) => {
  await openApp(page, '/settings');
  const card = page.getByTestId('settings-email-card');
  await expect(card).toBeVisible();
  await expect(card.getByText('Email', { exact: true })).toBeVisible();
  await screenshotElement(card, 'settings-email-en.png');
});

test('verify-email — ссылка без токена (en)', async ({ page }) => {
  await openApp(page, '/verify-email');
  await expect(page.getByText('Email confirmation').first()).toBeVisible();
  await expect(
    page.getByText('The link is invalid or incomplete.'),
  ).toBeVisible();
  await screenshotPage(page, 'verify-email-en.png');
});
