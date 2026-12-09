import { expect, test } from '@playwright/test';

import {
  expectNoRawI18nKeys,
  openApp,
  openTables,
  prepare,
  registerAccount,
  screenshotPage,
  servedUrl,
  signInViaUI,
} from './helpers';

/**
 * ─── LANDMARK: TABLES SPEC ─────────────────────────────────────────────────
 * Список столов, мастер создания, приглашение и вход по коду.
 *
 * Сценарии, которые создают столы, идут только в desktop-проекте и под
 * отдельным аккаунтом `visual-tables`: мутация общего `visual-empty` сломала
 * бы снимок первого входа в параллельном проекте. Снимки списка используют
 * воркерские аккаунты с уже посеянными столами.
 */
const INVITE_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const FIXTURE_CODE = 'ABCD2345';

test.describe('столы: список', () => {
  test('/tables — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openTables(page);

    await expect(page.getByTestId('party-invite')).toHaveCount(1);
    await expect(page.getByTestId('tables-archive')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'New table' })).toHaveAttribute(
      'href',
      '/tables/new',
    );

    await expectNoRawI18nKeys(page, 'tables (en)');
    await screenshotPage(page, 'tables-en.png');
  });

  test('/tables — ru', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, '/tables');

    await expect(
      page.getByRole('heading', { name: 'Мои столы', level: 1 }),
    ).toBeVisible();
    await expect(page.getByTestId('party-card')).toHaveCount(2);

    await expectNoRawI18nKeys(page, 'tables (ru)');
    await screenshotPage(page, 'tables-ru.png');
  });

  test('/tables — пусто', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context, { account: 'canonical' });
    await openApp(page, '/tables');

    await expect(page.getByTestId('tables-empty')).toBeVisible();
    await expect(page.getByText('No tables yet')).toBeVisible();
    await expect(page.getByTestId('party-card')).toHaveCount(0);
    await screenshotPage(page, 'tables-empty-en.png');
  });
});

test.describe('вход по коду', () => {
  test(
    '/join — подтверждение (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'canonical' });
      await openApp(page, `/join/${FIXTURE_CODE}`);

      await expect(page.getByTestId('join-confirm')).toBeVisible();
      await expect(page.getByTestId('join-code-value')).toHaveValue(
        FIXTURE_CODE,
      );
      await expect(page.getByTestId('join-submit')).toBeEnabled();
      await expectNoRawI18nKeys(page, 'join (en)');
      await screenshotPage(page, 'join-confirm-en.png');
    },
  );

  test(
    '/join — код неверной формы',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'canonical' });
      await openApp(page, '/join/abc');

      await expect(page.getByTestId('join-invalid-code')).toBeVisible();
      await expect(page.getByTestId('join-submit')).toBeDisabled();
    },
  );
});

test.describe('создание стола и приглашение', { tag: '@desktop' }, () => {
  test(
    'создаёт стол, показывает код и QR',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'tables', theme: 'light' });
      await openApp(page, '/tables/new');

      await expect(
        page.getByRole('heading', { name: 'Create a table', level: 1 }),
      ).toBeVisible();
      await screenshotPage(page, 'tables-new-game-en.png');

      await page.locator('[data-testid^="tables-game-"]').first().click();
      await expect(page.getByTestId('tables-step-edition')).toBeVisible();
      await screenshotPage(page, 'tables-new-edition-en.png');

      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await expect(page.getByTestId('tables-step-details')).toBeVisible();
      await page.getByTestId('table-name-input').fill('Visual Campaign');
      await page
        .getByTestId('table-description-input')
        .fill('A table created for the screenshot suite.');
      await screenshotPage(page, 'tables-new-details-en.png');

      await page.getByTestId('table-create-submit').click();
      await expect(page.getByTestId('table-created')).toBeVisible();
      await expect(page.getByTestId('invite-code')).toHaveValue(INVITE_CODE);
      await expect(page.getByTestId('invite-qr')).toBeVisible();

      // Код и ссылка случайны по замыслу сервера: в кадре остаётся только
      // вёрстка, сами значения маскируются.
      await screenshotPage(page, 'tables-created-en.png', {
        mask: [
          page.getByTestId('invite-code'),
          page.getByTestId('invite-link'),
          page.getByTestId('invite-qr'),
        ],
      });

      await page.getByTestId('table-created-open').click();
      await expect(
        page.getByRole('heading', { name: 'Visual Campaign', level: 1 }),
      ).toBeVisible();
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('invite-dialog')).toBeVisible();
      await page.getByTestId('invite-issue').click();
      await expect(page.getByTestId('invite-code')).toHaveValue(INVITE_CODE);
      await screenshotPage(page, 'table-invite-en.png', {
        mask: [
          page.getByTestId('invite-code'),
          page.getByTestId('invite-link'),
          page.getByTestId('invite-qr'),
        ],
      });
    },
  );

  test(
    'вступление по коду создаёт членство только через POST',
    { tag: '@fast' },
    async ({ page, context, browser }) => {
      await prepare(context, { account: 'tables' });

      const gamesResponse = await page.request.get('/api/games');
      expect(gamesResponse.status()).toBe(200);
      const games = (await gamesResponse.json()) as {
        games: { editions: { id: string }[] }[];
      };
      const systemId = games.games[0]?.editions[0]?.id;
      expect(systemId, 'в каталоге есть хотя бы одна редакция').toBeTruthy();

      const created = await page.request.post('/api/parties', {
        data: { name: 'Join Campaign', systemId },
      });
      expect(created.status()).toBe(201);
      const createdBody = (await created.json()) as {
        party: { id: string };
        invite: { code: string };
      };
      const partyId = createdBody.party.id;
      const code = createdBody.invite.code;

      // Второй аккаунт — тот, кто вступает.
      const joinerContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      const joinerPage = await joinerContext.newPage();
      const joiner = await registerAccount(
        joinerPage,
        'tables-join',
        'Join Tester',
      );
      await signInViaUI(joinerPage, joiner);

      // GET подтверждения не создаёт членство.
      await joinerPage.goto(`/join/${code}`);
      await expect(joinerPage.getByTestId('join-confirm')).toBeVisible();
      const before = await joinerPage.request.get(`/api/parties/${partyId}`);
      expect(before.status(), 'GET /join не вступает в стол').toBe(404);

      await joinerPage.getByTestId('join-submit').click();
      await joinerPage.waitForURL(new RegExp(`/tables/${partyId}.*welcome=1`), {
        timeout: 30_000,
      });
      await expect(joinerPage.getByTestId('table-welcome')).toBeVisible();

      const after = await joinerPage.request.get(`/api/parties/${partyId}`);
      expect(after.status()).toBe(200);
      const detail = (await after.json()) as {
        party: { memberCount: number };
      };
      expect(detail.party.memberCount).toBe(2);

      await joinerContext.close();
    },
  );

  test(
    'неверный код не вступает',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'tables' });
      await openApp(page, '/join/ZZZZZZZZ');

      await page.getByTestId('join-submit').click();
      await expect(page.getByTestId('join-error')).toBeVisible();
      await expect(page.getByTestId('join-error')).toContainText(
        'invalid or has expired',
      );
    },
  );
});
