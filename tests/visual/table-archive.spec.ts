import { expect, test } from '@playwright/test';

import {
  expectNoRawI18nKeys,
  firstSystemId,
  getState,
  openApp,
  prepare,
  registerAccount,
  screenshotPage,
  signInViaUI,
} from './helpers';

/**
 * ─── LANDMARK: TABLE ARCHIVE ACTION ─────────────────────────────────────────
 * Действие «Убрать в архив» на `/tables` и read-only вид архивного стола.
 *
 * Функциональный сценарий идёт под временным аккаунтом: он создаёт стол через
 * API и проходит путь owner → архив → восстановление целиком через UI, не
 * трогая посеянные столы воркера (иначе снимки соседних спек зависели бы от
 * порядка файлов). Снимки архивного стола — на воркерских фикстурах: нужен
 * стол, где спрашивающий действительно владелец.
 *
 * Спека вынесена отдельным файлом: `tables.spec.ts` и `archive.spec.ts` уже
 * на пределе 400 строк, а сценарий принадлежит обоим экранам сразу.
 */

test.describe('архивация стола из интерфейса', () => {
  test(
    'owner: убирает активный стол в архив и возвращает из архива',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-action',
        'Archive Action Tester',
      );
      expect(account.uid, 'временный аккаунт зарегистрирован').toBeTruthy();

      const created = await page.request.post('/api/parties', {
        data: {
          name: 'Archive Action Campaign',
          systemId: await firstSystemId(page),
        },
      });
      expect(created.status(), 'создание стола').toBe(201);
      const partyId = ((await created.json()) as { party: { id: string } })
        .party.id;
      // Вход через UI, а не только API: страница читает и сессию, и профиль.
      await signInViaUI(page, account);

      // 1. Рабочий список: у своего стола есть действие архивации.
      await openApp(page, '/tables');
      const card = page.locator(`[data-party-id="${partyId}"]`);
      await expect(card).toBeVisible();
      await expect(card.getByTestId('party-invite')).toBeVisible();
      await card.getByTestId('party-archive').click();

      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Move the table to the archive?');
      await dialog.getByTestId('party-archive-confirm').click();

      // 2. Карточка ушла из активных, badge архива вырос.
      await expect(card).toHaveCount(0);
      await expect(page.getByTestId('tables-empty')).toBeVisible();
      await expect(page.getByTestId('tables-archive-badge')).toContainText(
        'Archive (1)',
      );

      // 3. Стол виден в архиве и восстанавливается оттуда.
      await openApp(page, '/archive?tab=tables');
      const archivedCard = page.getByTestId(`archive-table-${partyId}`);
      await expect(archivedCard).toBeVisible();
      await archivedCard
        .getByTestId(`archive-table-restore-${partyId}`)
        .click();
      await expect(archivedCard).toHaveCount(0);
      await expect(page.getByTestId('tables-tab')).toContainText('(0)');

      // 4. Восстановленный стол снова в активном списке.
      await openApp(page, '/tables');
      await expect(page.locator(`[data-party-id="${partyId}"]`)).toBeVisible();
      await expect(page.getByTestId('tables-archive-badge')).toHaveCount(0);
    },
  );
});

test.describe('архивный стол: read-only', () => {
  test(
    'desktop: архивный стол только для чтения',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.archivedGmId}`);

      await expect(page.getByTestId('table-archived-banner')).toBeVisible();
      // «Экран стола» на архивном столе виден и на «Обзоре» (D92), но только
      // как read-only статус: ссылки нет — выпуск disabled, управления нет.
      const linkBox = page.getByTestId('display-link-box');
      await expect(linkBox).toBeVisible();
      await expect(linkBox).toHaveAttribute('data-audience', 'gm');
      await expect(linkBox).toHaveAttribute('data-state', 'none');
      await expect(
        linkBox.getByRole('button', { name: 'Create link' }),
      ).toBeDisabled();
      await expect(
        linkBox.getByRole('button', { name: 'Reissue link' }),
      ).toHaveCount(0);
      await expect(linkBox.getByRole('button', { name: 'Revoke' })).toHaveCount(
        0,
      );
      await expect(page.getByTestId('display-link-url')).toHaveCount(0);
      // Владелец архивного стола не получает действий: приглашение и правки
      // появятся только после восстановления.
      await expect(page.getByTestId('table-invite')).toHaveCount(0);
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(
        page.locator(
          '[data-testid="edit-button"], [data-testid="save-button"]',
        ),
      ).toHaveCount(0);
      // Latest session без сессий: одно пустое сообщение, без дубля и без
      // строки «Last session: No sessions yet».
      const latestCard = page.getByTestId('latest-session-card');
      await expect(latestCard).toBeVisible();
      await expect(latestCard).toContainText('No sessions yet');
      await expect(latestCard).not.toContainText('Last session:');
      expect(
        await latestCard.evaluate(
          (element) =>
            ((element.textContent ?? '').match(/No sessions yet/g) ?? [])
              .length,
        ),
        'дубль пустого состояния Latest session',
      ).toBe(1);
      await expectNoRawI18nKeys(page, 'архивный стол (en)');
      await screenshotPage(page, 'table-archived-readonly-desktop-en.png');
    },
  );

  test(
    'mobile: архивный стол только для чтения',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.archivedGmId}`);

      await expect(page.getByTestId('table-archived-banner')).toBeVisible();
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      // На телефоне мастера блок тоже на «Обзоре» и тоже только read-only.
      const linkBox = page.getByTestId('display-link-box');
      await expect(linkBox).toBeVisible();
      await expect(linkBox).toHaveAttribute('data-state', 'none');
      await expect(
        linkBox.getByRole('button', { name: 'Create link' }),
      ).toBeDisabled();
      await expect(linkBox.getByRole('button', { name: 'Revoke' })).toHaveCount(
        0,
      );
      await expectNoRawI18nKeys(page, 'архивный стол mobile (en)');
      await screenshotPage(page, 'table-archived-readonly-mobile-en.png');
    },
  );
});
