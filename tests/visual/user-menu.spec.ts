import { expect, test, type Page } from '@playwright/test';

import type { Language } from '@/lib/language';

import { openApp, prepare, screenshotPage } from './helpers';
import { readAdminState } from './state';

/**
 * ─── LANDMARK: PROFILE MENU VISUAL SPEC ────────────────────────────────────
 * Выпадающее меню профиля в правом верхнем углу — отдельный экран, который
 * раньше не попадал ни в один снимок.
 *
 * Покрыты:
 *   • обычный пользователь (canonical `visual-tests`, стабильный логин);
 *   • администратор (пункт Administration);
 *   • русская локаль.
 *
 * Админский вариант использует служебного админа, которого сеет
 * scripts/visual.sh; при запуске с --base-url его нет, поэтому тест
 * пропускается (как и остальные админские снимки).
 */

const admin = readAdminState();

async function openUserMenu(
  page: Page,
  language: Language = 'en',
): Promise<void> {
  await page
    .getByRole('button', {
      name:
        language === 'ru' ? /Открыть меню пользователя/i : /Open user menu/i,
    })
    .click();
  await expect(page.getByRole('menu')).toBeVisible();
}

test.describe('profile menu', () => {
  test('profile menu — обычный пользователь (en)', async ({
    page,
    context,
  }) => {
    await prepare(context, { account: 'canonical', theme: 'light' });
    await openApp(page, '/');
    await openUserMenu(page);

    const menu = page.getByRole('menu');
    await expect(menu.getByText('Visual Tester')).toBeVisible();
    await expect(menu.getByText('visual-tests', { exact: true })).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Display Settings' }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Presentation' }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Settings', exact: true }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Refresh', exact: true }),
    ).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
    // У обычного пользователя пункта админки быть не должно.
    await expect(
      menu.getByRole('menuitem', { name: 'Administration' }),
    ).toHaveCount(0);
    // Версия переехала в футер страницы: в меню профиля её больше нет,
    // иначе подпись дублировалась бы в двух местах.
    await expect(menu.getByText(/v\d+\.\d+\.\d+/)).toHaveCount(0);

    await screenshotPage(page, 'profile-menu-en.png');

    await menu.getByRole('menuitem', { name: 'Presentation' }).click();
    await expect(page).toHaveURL(/\/showcase$/);
    await expect(
      page.getByRole('heading', {
        name: 'Digital Character Sheets',
        level: 1,
      }),
    ).toBeVisible();
  });

  test(
    'display settings — модалка (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'canonical', theme: 'light' });
      await openApp(page, '/');
      await openUserMenu(page);

      await page.getByRole('menuitem', { name: 'Display Settings' }).click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('heading', { name: 'Display Settings' }),
      ).toBeVisible();
      await expect(
        dialog.getByText('Font Size', { exact: true }),
      ).toBeVisible();
      await expect(dialog.getByText('UI Scale', { exact: true })).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Reset to defaults' }),
      ).toBeVisible();

      await screenshotPage(page, 'display-settings-en.png');
    },
  );

  test(
    'display settings — 140% текста и 150% UI не выносят «+» за экран',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await context.addInitScript(() => {
        localStorage.setItem('ui-text-scale', '1.4');
        localStorage.setItem('ui-scale', '1.5');
      });
      await prepare(context, { account: 'canonical', theme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
      await openApp(page, '/');
      await openUserMenu(page);

      const menu = page.locator('[data-radix-popper-content-wrapper]').first();
      await expect(menu).toBeVisible();
      await expect(menu.locator(':scope > *').first()).toHaveCSS(
        'scale',
        '1.5',
      );
      const menuBox = await menu.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.x).toBeGreaterThanOrEqual(0);
      expect(menuBox!.y).toBeGreaterThanOrEqual(0);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(390.5);
      expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(844.5);

      await page.getByRole('menuitem', { name: 'Display Settings' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS('scale', '1.5');

      const layout = await dialog.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const plus = el.querySelector<HTMLElement>(
          'button[aria-label="Increase text size"]',
        )!;
        const plusBox = plus.getBoundingClientRect();
        return {
          box: box.toJSON(),
          plus: plusBox.toJSON(),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        };
      });
      expect(layout.box.x).toBeGreaterThanOrEqual(0);
      expect(layout.box.y).toBeGreaterThanOrEqual(0);
      expect(layout.box.right).toBeLessThanOrEqual(390.5);
      expect(layout.box.bottom).toBeLessThanOrEqual(844.5);
      expect(layout.plus.left).toBeGreaterThanOrEqual(layout.box.left);
      expect(layout.plus.right).toBeLessThanOrEqual(layout.box.right);
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 8);
    },
  );

  test(
    'ui scale 80% — dashboard (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'canonical', theme: 'light' });
      await openApp(page, '/');
      await openUserMenu(page);

      await page.getByRole('menuitem', { name: 'Display Settings' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      const decrease = dialog.getByRole('button', {
        name: 'Decrease UI scale',
      });
      for (let i = 0; i < 2; i += 1) {
        await decrease.click();
        await page.waitForTimeout(200);
      }
      await expect(dialog).toContainText('80%');

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect
        .poll(() =>
          page.evaluate(() =>
            getComputedStyle(document.documentElement)
              .getPropertyValue('--ui-scale')
              .trim(),
          ),
        )
        .toBe('0.8');

      await screenshotPage(page, 'dashboard-ui-scale-80-en.png');
    },
  );

  test('profile menu — администратор (en)', async ({ page, context }) => {
    test.skip(
      !admin,
      'нет админского аккаунта в .visual-state.json — запустите npm run test:visual',
    );

    await prepare(context, { account: 'admin', theme: 'light' });
    await openApp(page, '/');
    await openUserMenu(page);

    const menu = page.getByRole('menu');
    await expect(menu.getByText('Administrator')).toBeVisible();
    await expect(menu.getByText('admin', { exact: true })).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Administration' }),
    ).toBeVisible();
    await expect(menu.getByText(/v\d+\.\d+\.\d+/)).toHaveCount(0);

    await screenshotPage(page, 'profile-menu-admin-en.png');
  });

  test('profile menu — обычный пользователь (ru)', async ({
    page,
    context,
  }) => {
    await prepare(context, {
      account: 'canonical',
      theme: 'light',
      language: 'ru',
    });
    await openApp(page, '/');
    await openUserMenu(page, 'ru');

    const menu = page.getByRole('menu');
    await expect(menu.getByText('Visual Tester')).toBeVisible();
    await expect(menu.getByText('visual-tests', { exact: true })).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Настройки отображения' }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Презентация' }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Настройки', exact: true }),
    ).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Выйти' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Админка' })).toHaveCount(
      0,
    );
    await expect(menu.getByText(/v\d+\.\d+\.\d+/)).toHaveCount(0);

    await screenshotPage(page, 'profile-menu-ru.png');
  });
});
