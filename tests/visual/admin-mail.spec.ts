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
  await openApp(page, '/admin/mail');
  await expect(page.getByText('Mail channel').first()).toBeVisible();
  await expect(
    page.getByText('Mail is disabled in the instance config.').first(),
  ).toBeVisible();
  await screenshotPage(page, 'admin-mail-en.png');
});
