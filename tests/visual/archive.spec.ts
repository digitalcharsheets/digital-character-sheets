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
 * Страница `/archive`: вкладки «Персонажи», «Корзина» и «Столы», карточки со
 * сроком и действиями. Листы создаются через API во временном аккаунте, чтобы
 * не менять seeded-данные других сценариев; столы — тоже, кроме снимков
 * списка: там нужны посеянные архивные столы воркера (владелец и игрок).
 */
async function seedArchive(page: import('@playwright/test').Page) {
  const archived = await page.request.post('/api/characters', {
    data: { systemId: 'dnd5e', name: 'Archived Hero' },
  });
  expect([200, 201], 'создание архивного листа').toContain(archived.status());
  const archivedId = ((await archived.json()) as { id: string }).id;
  const moved = await page.request.post(
    `/api/characters/${encodeURIComponent(archivedId)}/archive`,
  );
  expect(moved.status(), 'перенос в архив').toBe(200);

  const deleted = await page.request.post('/api/characters', {
    data: { systemId: 'dnd5e', name: 'Deleted Hero' },
  });
  expect([200, 201], 'создание удалённого листа').toContain(deleted.status());
  const deletedId = ((await deleted.json()) as { id: string }).id;
  const trashed = await page.request.delete(
    `/api/characters/${encodeURIComponent(deletedId)}`,
  );
  expect(trashed.status(), 'перенос в корзину').toBe(200);

  return { archivedId, deletedId };
}

test.describe('архив и корзина', () => {
  test(
    'desktop: архив и корзина (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(page, 'archive', 'archive');
      const { archivedId, deletedId } = await seedArchive(page);
      const trashedPartyId = await createTrashedParty(page, 'Trashed Table');

      await signInViaUI(page, account);
      await openApp(page, '/archive');

      await expect(page.getByTestId('archive-page')).toBeVisible();
      await expect(
        page.getByTestId(`archive-item-${archivedId}`),
      ).toBeVisible();
      // Архивная карточка листа — та же CharacterCard-вью, что на главной:
      // с бейджем редакции, а не отдельной упрощённой строкой.
      await expect(
        page
          .getByTestId(`archive-item-${archivedId}`)
          .getByTestId('edition-badge'),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'архив (en)');
      await screenshotPage(page, 'archive-desktop-en.png');

      await page.getByTestId('trash-tab').click();
      await expect(page.getByTestId(`archive-item-${deletedId}`)).toBeVisible();
      // Стол в корзине — тот же PartyCard, что в архиве и на главной.
      const trashedTable = page.getByTestId(
        `archive-party-trash-${trashedPartyId}`,
      );
      await expect(trashedTable).toBeVisible();
      await expect(trashedTable.getByTestId('party-card')).toBeVisible();
      await expect(trashedTable.getByTestId('edition-badge')).toBeVisible();
      await expectNoRawI18nKeys(page, 'корзина (en)');
      await screenshotPage(page, 'archive-trash-desktop-en.png');
    },
  );

  test(
    'архив: удаление перемещает лист в корзину без восстановления',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-delete',
        'archive-delete',
      );
      const { archivedId } = await seedArchive(page);
      await signInViaUI(page, account);
      await openApp(page, '/archive');

      const item = page.getByTestId(`archive-item-${archivedId}`);
      await expect(item).toBeVisible();
      await item.getByTestId('delete-character').click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/14 days/i)).toBeVisible();
      await dialog.getByRole('button', { name: 'Delete' }).click();

      await expect(item).toHaveCount(0);
      await page.getByTestId('trash-tab').click();
      await expect(
        page.getByTestId(`archive-item-${archivedId}`),
      ).toBeVisible();
    },
  );

  test(
    'очистка архива столов уводит их в корзину',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-clear',
        'archive-clear',
      );
      const partyId = await createArchivedParty(page, 'Clear Archive');
      await signInViaUI(page, account);
      await openApp(page, '/archive?tab=tables');

      await expect(page.getByTestId(`archive-table-${partyId}`)).toBeVisible();
      await page.getByTestId('clear-archive').click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await dialog.getByTestId('confirm-clear').click();

      await expect(page.getByTestId(`archive-table-${partyId}`)).toHaveCount(0);
      await expect(page.getByTestId('tables-tab')).toContainText('(0)');
      await page.getByTestId('trash-tab').click();
      await expect(
        page.getByTestId(`archive-party-trash-${partyId}`),
      ).toBeVisible();
    },
  );

  test(
    'окончательное удаление стола из корзины',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-purge',
        'archive-purge',
      );
      const partyId = await createArchivedParty(page, 'Purge Me');
      const deleted = await page.request.delete(
        `/api/parties/${encodeURIComponent(partyId)}`,
      );
      expect(deleted.status(), 'перенос стола в корзину').toBe(200);

      await signInViaUI(page, account);
      await openApp(page, '/archive?tab=trash');

      const card = page.getByTestId(`archive-party-trash-${partyId}`);
      await expect(card).toBeVisible();
      await page.getByTestId(`archive-party-trash-purge-${partyId}`).click();
      await expect(card).toHaveCount(0);
      const trash = await page.request.get('/api/parties/trash');
      expect(((await trash.json()) as { parties: unknown[] }).parties).toEqual(
        [],
      );
    },
  );

  test(
    'очистка корзины убирает листы и столы вместе',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-clear-trash',
        'archive-clear-trash',
      );
      const { deletedId } = await seedArchive(page);
      const partyId = await createArchivedParty(page, 'Trash Together');
      const deletedParty = await page.request.delete(
        `/api/parties/${encodeURIComponent(partyId)}`,
      );
      expect(deletedParty.status(), 'перенос стола в корзину').toBe(200);

      await signInViaUI(page, account);
      await openApp(page, '/archive?tab=trash');
      await expect(page.getByTestId(`archive-item-${deletedId}`)).toBeVisible();
      await expect(
        page.getByTestId(`archive-party-trash-${partyId}`),
      ).toBeVisible();
      await expect(page.getByTestId('trash-tab')).toContainText('(2)');

      await page.getByTestId('clear-trash').click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await dialog.getByTestId('confirm-clear').click();

      await expect(page.getByTestId(`archive-item-${deletedId}`)).toHaveCount(
        0,
      );
      await expect(
        page.getByTestId(`archive-party-trash-${partyId}`),
      ).toHaveCount(0);
      await expect(page.getByTestId('trash-tab')).toContainText('(0)');
      await expect(page.getByTestId('archive-empty')).toBeVisible();
    },
  );

  test('mobile: архив (en)', { tag: '@mobile' }, async ({ page, context }) => {
    await prepare(context);
    const account = await registerAccount(
      page,
      'archive-mobile',
      'archive-mobile',
    );
    const { archivedId } = await seedArchive(page);

    await signInViaUI(page, account);
    await openApp(page, '/archive');

    await expect(page.getByTestId(`archive-item-${archivedId}`)).toBeVisible();
    await expectNoRawI18nKeys(page, 'архив mobile (en)');
    await screenshotPage(page, 'archive-mobile-en.png');
  });
});

/**
 * Стол сразу в архиве у временного аккаунта: сценарии restore/delete не
 * должны менять посеянные столы воркера — иначе снимки соседних сценариев
 * зависят от порядка файлов.
 */
async function createArchivedParty(
  page: import('@playwright/test').Page,
  name: string,
): Promise<string> {
  const created = await page.request.post('/api/parties', {
    data: { name, systemId: await firstSystemId(page) },
  });
  expect(created.status(), 'создание стола').toBe(201);
  const partyId = ((await created.json()) as { party: { id: string } }).party
    .id;
  const archived = await page.request.post(
    `/api/parties/${encodeURIComponent(partyId)}/archive`,
  );
  expect(archived.status(), 'перенос стола в архив').toBe(200);
  return partyId;
}

/** Стол сразу в корзине: нужен для снимка, где рядом лист и стол. */
async function createTrashedParty(
  page: import('@playwright/test').Page,
  name: string,
): Promise<string> {
  const partyId = await createArchivedParty(page, name);
  const deleted = await page.request.delete(
    `/api/parties/${encodeURIComponent(partyId)}`,
  );
  expect(deleted.status(), 'перенос стола в корзину').toBe(200);
  return partyId;
}

test.describe('архив: вкладка «Столы»', () => {
  test(
    'desktop: владелец и игрок (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, '/archive?tab=tables');

      // Deep link сразу открывает вкладку и её счётчик.
      await expect(page.getByTestId('tables-tab')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('archive-tables')).toBeVisible();
      await expect(page.getByTestId('tables-tab')).toContainText('(2)');

      const ownerCard = page.getByTestId(
        `archive-table-${parties!.archivedGmId}`,
      );
      await expect(ownerCard).toBeVisible();
      await expect(
        ownerCard.getByTestId(`archive-table-restore-${parties!.archivedGmId}`),
      ).toBeVisible();
      await expect(
        ownerCard.getByTestId(`archive-table-trash-${parties!.archivedGmId}`),
      ).toBeVisible();
      await expect(ownerCard).toContainText('GM');
      await expect(ownerCard).toContainText('12 days ago');

      const playerCard = page.getByTestId(
        `archive-table-${parties!.archivedPlayerId}`,
      );
      await expect(playerCard).toBeVisible();
      await expect(
        playerCard.getByTestId(
          `archive-table-restore-${parties!.archivedPlayerId}`,
        ),
      ).toHaveCount(0);
      await expect(
        playerCard.getByTestId(
          `archive-table-open-${parties!.archivedPlayerId}`,
        ),
      ).toHaveAttribute('href', `/tables/${parties!.archivedPlayerId}`);
      await expect(playerCard).toContainText('The GM restores this table');
      await expect(playerCard).toContainText('Player');

      await expectNoRawI18nKeys(page, 'архив столов (en)');
      await screenshotPage(page, 'archive-tables-desktop-en.png');

      // Архив → архивный стол → Back ведёт обратно во вкладку «Столы», а не
      // в /tables: цель — предыдущее место истории.
      await playerCard
        .getByTestId(`archive-table-open-${parties!.archivedPlayerId}`)
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/tables/${parties!.archivedPlayerId}$`),
      );
      const back = page.getByRole('link', { name: 'Back', exact: true });
      await expect(back).toHaveAttribute('href', '/archive?tab=tables');
      await back.click();
      await expect(page).toHaveURL(/\/archive\?tab=tables$/);
      await expect(page.getByTestId('tables-tab')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByTestId('archive-tables')).toBeVisible();

      // Переключение синхронизирует адрес; «Персонажи» — вкладка по умолчанию.
      await page.getByTestId('trash-tab').click();
      await expect(page).toHaveURL(/\/archive\?tab=trash$/);
      await page.getByTestId('tables-tab').click();
      await expect(page).toHaveURL(/\/archive\?tab=tables$/);
      await page.getByTestId('archive-tab').click();
      await expect(page).toHaveURL(/\/archive$/);
    },
  );

  test(
    'desktop: без оформления игр акцент не включается',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context, { gameTheme: false });
      await openApp(page, '/archive?tab=tables');

      await expect(
        page.getByTestId(`archive-table-${parties!.archivedGmId}`),
      ).toBeVisible();
      // При выключенном оформлении карточки нейтральны: `data-card-accent`
      // не ставится ни одной из них.
      await expect(page.locator('[data-card-accent]')).toHaveCount(0);
    },
  );

  test(
    'desktop: тёмная тема (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context, { theme: 'dark' });
      await openApp(page, '/archive?tab=tables');

      await expect(
        page.getByTestId(`archive-table-${parties!.archivedGmId}`),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'архив столов dark (en)');
      await screenshotPage(page, 'archive-tables-dark-en.png');
    },
  );

  test(
    'mobile: вкладка «Столы» (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, '/archive?tab=tables');

      await expect(
        page.getByTestId(`archive-table-${parties!.archivedGmId}`),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'архив столов mobile (en)');
      await screenshotPage(page, 'archive-tables-mobile-en.png');
    },
  );

  test(
    'owner: восстановление убирает стол из архива',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-restore',
        'archive-restore',
      );
      const partyId = await createArchivedParty(page, 'Restore Me');

      await signInViaUI(page, account);
      await openApp(page, '/archive?tab=tables');

      const card = page.getByTestId(`archive-table-${partyId}`);
      await expect(card).toBeVisible();
      await card.getByTestId(`archive-table-restore-${partyId}`).click();
      await expect(card).toHaveCount(0);
      await expect(page.getByTestId('tables-tab')).toContainText('(0)');

      const archived = await page.request.get('/api/parties?archived=1');
      const archivedBody = (await archived.json()) as {
        parties: { id: string }[];
      };
      expect(
        archivedBody.parties.some((party) => party.id === partyId),
        'стол ушёл из архива',
      ).toBe(false);
      const active = await page.request.get('/api/parties');
      const activeBody = (await active.json()) as { parties: { id: string }[] };
      expect(
        activeBody.parties.some((party) => party.id === partyId),
        'стол вернулся в активные',
      ).toBe(true);
    },
  );

  test(
    'owner: удаление из архива отправляет стол в корзину',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const account = await registerAccount(
        page,
        'archive-trash-party',
        'archive-trash-party',
      );
      const partyId = await createArchivedParty(page, 'Trash Me');

      await signInViaUI(page, account);
      await openApp(page, '/archive?tab=tables');

      await page.getByTestId(`archive-table-trash-${partyId}`).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/14 days/i)).toBeVisible();
      await dialog.getByTestId('archive-table-trash-confirm').click();

      await expect(page.getByTestId(`archive-table-${partyId}`)).toHaveCount(0);
      await expect(page.getByTestId('tables-tab')).toContainText('(0)');
      const detail = await page.request.get(`/api/parties/${partyId}`);
      expect(detail.status(), 'стол больше не читается участником').toBe(404);

      // Удалённый стол обязан появиться в «Корзине» и оттуда восстановиться:
      // раньше кнопка «Удалить в корзину» прятала его безвозвратно.
      await page.getByTestId('trash-tab').click();
      const trashCard = page.getByTestId(`archive-party-trash-${partyId}`);
      await expect(trashCard).toBeVisible();
      await expect(trashCard).toContainText('Trash Me');
      await page.getByTestId(`archive-party-trash-restore-${partyId}`).click();
      await expect(trashCard).toHaveCount(0);
      const restored = await page.request.get(`/api/parties/${partyId}`);
      expect(restored.status(), 'стол вернулся из корзины').toBe(200);
    },
  );
});

test.describe('/tables?archived=1: архив только для чтения', () => {
  test(
    'deep link показывает архив без действий',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, '/tables?archived=1');

      await expect(page.getByTestId('tables-archived-view')).toBeVisible();
      await expect(page.getByTestId('party-card')).toHaveCount(2);
      await expect(page.getByTestId('party-card').first()).toContainText(
        'Archived',
      );
      // Управления на этом экране нет: restore/delete живут в /archive,
      // карточки ведут в read-only стол.
      await expect(
        page.getByRole('button', { name: 'Restore', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByTestId('tables-back-active')).toHaveAttribute(
        'href',
        '/tables',
      );
      await expectNoRawI18nKeys(page, '/tables?archived=1 (en)');

      // «К активным столам» — back-like: холодный deep link заменяет запись
      // на /tables, а не добавляет шаг и не оставляет стрелку «вперёд».
      const historyBefore = await page.evaluate(() => window.history.length);
      await page.getByTestId('tables-back-active').click();
      await expect(page).toHaveURL(/\/tables$/);
      await expect(page.getByTestId('tables-archived-view')).toHaveCount(0);
      await expect(page.getByTestId('tables-new')).toBeVisible();
      expect(await page.evaluate(() => window.history.length)).toBe(
        historyBefore,
      );
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveCount(0);
    },
  );
});
