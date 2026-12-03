import { expect, test } from '@playwright/test';

import { openApp, prepare, screenshotPage } from './helpers';

/**
 * Страница /admin/mail. В визуальном стенде почта выключена, поэтому виден
 * честный статус «выключено» и нет активных действий — это и фиксируем.
 */
test.beforeEach(async ({ context }) => {
  await prepare(context, { account: 'admin', theme: 'light', language: 'en' });
});

test('admin — почтовый канал (en)', async ({ page }) => {
  // Та же ширина, что у /admin (standard 1152): вкладки не прыгают при
  // переключении «Обзор ↔ Почта». Сравниваем две страницы на одном вьюпорте,
  // а не фиксированное число: мобильный проект даёт полную ширину.
  const contentWidth = () =>
    page
      .locator('main > div')
      .first()
      .evaluate((element) => Math.round(element.getBoundingClientRect().width));
  await openApp(page, '/admin');
  const adminWidth = await contentWidth();
  await openApp(page, '/admin/mail');
  expect(await contentWidth()).toBe(adminWidth);
  await expect(page.getByText('Mail channel').first()).toBeVisible();
  await expect(
    page.getByText('Mail is disabled in the instance config.').first(),
  ).toBeVisible();
  await screenshotPage(page, 'admin-mail-en.png');
});
