import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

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

/** Сессия включает почту: в тестовом `dcs.config.json` канал выключен. */
async function withMailSession(
  context: BrowserContext,
  overrides: Record<string, unknown> = {},
) {
  await context.route('**/api/auth/session', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      success?: boolean;
      user?: Record<string, unknown>;
    };
    if (!body.user) {
      await route.fulfill({ response });
      return;
    }
    await route.fulfill({
      response,
      json: {
        ...body,
        user: {
          ...body.user,
          mailEnabled: true,
          mailAvailable: true,
          contactEmail: undefined,
          contactEmailVerifiedAt: undefined,
          contactEmailStatus: undefined,
          pendingContactEmail: undefined,
          emailOtpEnabled: false,
          totpEnabled: false,
          ...overrides,
        },
      },
    });
  });
}

async function openAddEmailForm(page: Page) {
  const card = page.getByTestId('settings-email-card');
  const addButton = card.getByRole('button', { name: 'Add email' });
  await expect(addButton).toBeVisible();
  await addButton.click();
  const form = page.getByTestId('settings-add-email-form');
  await expect(form).toBeVisible();
  return form;
}

async function fillAddEmailForm(
  form: Locator,
  email = 'new@example.com',
  password = 'correct-horse-battery',
) {
  await form.getByLabel('Email address').fill(email);
  await form.getByLabel('Current password').fill(password);
}

/** Открывает форму, заполняет её и отвечает заданной ошибкой email/add. */
async function submitAddEmail(
  page: Page,
  context: BrowserContext,
  response: {
    status: number;
    reason: string;
    headers?: Record<string, string>;
  },
) {
  await context.route('**/api/auth/email/add', (route) =>
    route.fulfill({
      status: response.status,
      headers: response.headers,
      json: { success: false, reason: response.reason },
    }),
  );
  await openApp(page, '/settings');
  const form = await openAddEmailForm(page);
  await fillAddEmailForm(form);
  await form.getByRole('button', { name: /^Add email/ }).click();
  return form;
}

test.describe('settings — добавление почты', () => {
  test('Enter в пароле отправляет email/add, а не профиль', async ({
    page,
    context,
  }) => {
    await withMailSession(context);
    let profileCalls = 0;
    let addBody: Record<string, unknown> | null = null;
    await context.route('**/api/auth/profile', async (route) => {
      profileCalls += 1;
      await route.fulfill({
        status: 403,
        json: { success: false, error: 'unexpected profile save' },
      });
    });
    await context.route('**/api/auth/email/add', async (route) => {
      addBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        json: {
          success: true,
          pendingContactEmail: addBody?.email,
        },
      });
    });

    await openApp(page, '/settings');
    const form = await openAddEmailForm(page);
    await expect(form.locator('#add-email-code')).toHaveCount(0);
    await fillAddEmailForm(form);
    await form.getByLabel('Current password').press('Enter');

    await expect(
      page.getByText('Verification email sent to the new address.'),
    ).toBeVisible();
    expect(addBody).toMatchObject({
      email: 'new@example.com',
      currentPassword: 'correct-horse-battery',
    });
    expect(profileCalls).toBe(0);
    await expect(page.getByText(/Pending confirmation:/)).toContainText(
      'new@example.com',
    );
  });

  test('429 показывает причину и держит кнопку с отсчётом', async ({
    page,
    context,
  }) => {
    await withMailSession(context);
    const form = await submitAddEmail(page, context, {
      status: 429,
      reason: 'rate_limited',
      headers: { 'Retry-After': '45' },
    });
    const submit = form.getByRole('button', { name: /^Add email/ });

    await expect(form.getByRole('alert')).toHaveText(
      'Too many attempts. Try again in 45s.',
    );
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveText(/Add email \(\d+\)/);

    const first = Number(
      (await submit.textContent())?.match(/\((\d+)\)/)?.[1] ?? 0,
    );
    await page.waitForTimeout(1100);
    const second = Number(
      (await submit.textContent())?.match(/\((\d+)\)/)?.[1] ?? 0,
    );
    expect(second).toBeLessThan(first);
  });

  test('409 занятого адреса не выдаёт себя за неверный пароль', async ({
    page,
    context,
  }) => {
    await withMailSession(context);
    const form = await submitAddEmail(page, context, {
      status: 409,
      reason: 'email_unavailable',
    });

    await expect(
      form.getByText(
        'This address is already taken or unavailable. Enter another one.',
      ),
    ).toBeVisible();
    await expect(
      page.getByText('Could not add the address. Check the password and code.'),
    ).toHaveCount(0);
    await expect(form.locator('#add-email-address')).toBeFocused();
  });

  test('неверный пароль называет причину и фокусирует поле', async ({
    page,
    context,
  }) => {
    await withMailSession(context);
    const form = await submitAddEmail(page, context, {
      status: 403,
      reason: 'invalid_password',
    });

    await expect(
      form.getByText(
        'The current password did not match. Check the keyboard layout and Caps Lock.',
      ),
    ).toBeVisible();
    await expect(form.locator('#add-email-password')).toBeFocused();
  });

  test('с TOTP код обязателен и уходит в email/add', async ({
    page,
    context,
  }) => {
    await withMailSession(context, { totpEnabled: true });
    let addBody: Record<string, unknown> | null = null;
    await context.route('**/api/auth/email/add', async (route) => {
      addBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        json: { success: true, pendingContactEmail: addBody?.email },
      });
    });

    await openApp(page, '/settings');
    const form = await openAddEmailForm(page);
    const code = form.locator('#add-email-code');
    await expect(code).toBeVisible();
    await expect(code).toHaveAttribute('required', '');
    await fillAddEmailForm(form);
    const submit = form.getByRole('button', { name: /^Add email/ });
    await expect(submit).toBeDisabled();
    await code.fill('123456');
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(
      page.getByText('Verification email sent to the new address.'),
    ).toBeVisible();
    expect(addBody).toMatchObject({ code: '123456' });
  });
});

test.describe('settings — почта на 390', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test(
    'форма и ошибка не разъезжаются по горизонтали',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await withMailSession(context);
      const form = await submitAddEmail(page, context, {
        status: 409,
        reason: 'email_unavailable',
      });
      await expect(
        form.getByText(
          'This address is already taken or unavailable. Enter another one.',
        ),
      ).toBeVisible();

      const box = await form.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390.5);

      const overflow = await page.evaluate(() => {
        const main = document.querySelector('main');
        return main ? main.scrollWidth - main.clientWidth : 0;
      });
      expect(overflow).toBeLessThanOrEqual(0);
    },
  );
});
