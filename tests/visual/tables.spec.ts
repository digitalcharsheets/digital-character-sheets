import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoRawI18nKeys,
  getState,
  openApp,
  openSeededPlayerTable,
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
    // Экспорт и архивация — только владельцу: на карточке игрока их нет.
    await expect(page.getByTestId('party-export')).toHaveCount(1);
    await expect(page.getByTestId('party-archive')).toHaveCount(1);
    // Архив вынесен из списка: секции `tables-archive` нет, badge ведёт во
    // вкладку «Столы» в /archive.
    await expect(page.getByTestId('tables-archive')).toHaveCount(0);
    const archiveBadge = page.getByTestId('tables-archive-badge');
    await expect(archiveBadge).toBeVisible();
    await expect(archiveBadge).toHaveText(/Archive \(2\)/);
    await expect(archiveBadge).toHaveAttribute('href', '/archive?tab=tables');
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
    await expect(page.getByTestId('tables-archive-badge')).toHaveCount(0);
    await screenshotPage(page, 'tables-empty-en.png');
  });

  test(
    'экспорт стола — конверт 4.0 без секретов',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context);
      await openTables(page);

      await page.getByTestId('party-export').click();
      const dialog = page.getByTestId('table-export-dialog');
      await expect(dialog).toBeVisible();
      await expectNoRawI18nKeys(page, 'table export');

      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('table-export-confirm').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(
        /^dcs_table_.+_\d{4}-\d{2}-\d{2}\.json$/,
      );

      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      const payload = JSON.parse(await readFile(filePath!, 'utf8')) as {
        metadata: { kind: string; version: string; tableCount: number };
        table: { name: string };
      };
      expect(payload.metadata).toMatchObject({
        kind: 'table',
        version: '4.0',
        tableCount: 1,
      });
      expect(payload.table.name).toBeTruthy();

      const raw = JSON.stringify(payload);
      // В файле только личные данные владельца: ни участников, ни uid,
      // ни инвайта.
      expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
      expect(raw).not.toMatch(/"g_[0-9A-Z]{10}"/);
      expect(raw).not.toContain('ownerUid');
      expect(raw).not.toContain('invite');
    },
  );

  test(
    'Backup All — листы и owner-столы',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/tables');

      await page.getByTestId('tools-menu-trigger').click();
      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('tools-backup').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(
        /^dcs_backup_.+_\d{4}-\d{2}-\d{2}\.json$/,
      );

      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      const payload = JSON.parse(await readFile(filePath!, 'utf8')) as {
        metadata: { kind: string; version: string; tableCount: number };
        characters: unknown[];
        tables: Array<{ name: string }>;
      };
      expect(payload.metadata).toMatchObject({
        kind: 'backup',
        version: '4.0',
      });
      // Посеянный аккаунт владеет одним столом; игрок в чужом в бэкап не идёт.
      expect(payload.metadata.tableCount).toBeGreaterThan(0);
      expect(payload.tables).toHaveLength(payload.metadata.tableCount);
      expect(Array.isArray(payload.characters)).toBe(true);

      const raw = JSON.stringify(payload);
      expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
      expect(raw).not.toContain('ownerUid');
      expect(raw).not.toContain('invite');
    },
  );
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

test.describe('стол: доступность и мобильный вид', () => {
  test(
    'axe: стол мастера — нет serious/critical',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);

      const blocking = await blockingViolations(page);
      expect(blocking, '/tables/<id>: axe serious/critical').toEqual([]);
    },
  );

  test(
    'стол игрока — мобильный вид',
    { tag: ['@fast', '@mobile'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await openSeededPlayerTable(page, context, parties!.playerId);
      await expect(page.getByTestId('roster-card').first()).toBeVisible();
      await screenshotPage(page, 'table-player-mobile-en.png');
    },
  );
});

test.describe('стол мастера', { tag: '@desktop' }, () => {
  test(
    'обзор, ростер, заметки и журнал',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);

      await expect(
        page.getByRole('heading', { name: 'The Glass Canyon', level: 1 }),
      ).toBeVisible();
      // Умная кнопка назад: холодный вход в стол ведёт к списку столов.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');
      await expect(page.getByTestId('roster-card')).toHaveCount(5);
      await expect(page.getByTestId('latest-session-card')).toContainText(
        'Session 12',
      );
      await expect(page.getByTestId('tab-notes')).toBeVisible();
      await expect(page.getByTestId('roster-add-npc')).toBeVisible();
      // В фикстуре NPC принадлежат напарнику, а не мастеру: переключателя
      // видимости у них быть не должно, но диалог своих NPC доступен.
      await expect(page.getByTestId('roster-npc-visible')).toHaveCount(0);
      await page.getByTestId('roster-add-npc').click();
      await expect(page.getByTestId('npc-dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('npc-dialog')).toHaveCount(0);
      await expect(page.getByTestId('table-edit')).toBeVisible();
      await page.getByTestId('table-edit').click();
      await expect(page.getByTestId('edit-table-dialog')).toBeVisible();
      await expect(page.getByTestId('edit-table-name')).toHaveValue(
        'The Glass Canyon',
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('edit-table-dialog')).toHaveCount(0);
      await screenshotPage(page, 'table-gm-overview-en.png');

      await page.getByTestId('tab-characters').click();
      await expect(page.getByTestId('roster-card')).toHaveCount(5);
      await screenshotPage(page, 'table-gm-characters-en.png');

      await page.getByTestId('tab-notes').click();
      await expect(page.getByTestId('note-card')).toHaveCount(2);
      await screenshotPage(page, 'table-gm-notes-en.png');

      await page.getByTestId('tab-journal').click();
      await expect(page.getByTestId('session-card')).toHaveCount(2);
      await expect(page.getByTestId('session-card').first()).toContainText(
        'The bridge is trapped',
      );
      await screenshotPage(page, 'table-gm-journal-en.png');
    },
  );

  test(
    'вкладки адресуемы и переживают F5',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      // Deep link на вкладку: журнал открывается сразу, без клика.
      await openApp(page, `/tables/${parties!.gmId}?tab=journal`);
      await expect(page.getByTestId('session-card').first()).toBeVisible();
      expect(new URL(page.url()).searchParams.get('tab')).toBe('journal');

      // F5 сохраняет вкладку: адрес, а не состояние React.
      await page.reload();
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('session-card').first()).toBeVisible();
      expect(new URL(page.url()).searchParams.get('tab')).toBe('journal');

      // Переключение пишет вкладку в адрес, но не плодит шагов истории:
      // возврат на обзор убирает параметр.
      await page.getByTestId('tab-characters').click();
      await expect(page).toHaveURL(/\?tab=characters/);
      await page.getByTestId('tab-overview').click();
      await expect(page).not.toHaveURL(/tab=/);

      // Дублирующей кнопки «К столам» в контенте больше нет: навигацию
      // держит одна смарт-стрелка в шапке.
      await expect(page.getByTestId('table-back')).toHaveCount(0);
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');

      // Неизвестная вкладка — обзор, а не пустой экран.
      await openApp(page, `/tables/${parties!.gmId}?tab=nope`);
      await expect(page.getByTestId('latest-session-card')).toBeVisible();
    },
  );

  test(
    '«Записать сессию» открывает форму с сегодняшней датой',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);

      await page.getByTestId('table-record-session').click();
      await expect(page.getByTestId('tab-journal')).toHaveAttribute(
        'data-state',
        'active',
      );
      await expect(page.getByTestId('session-title-input')).toBeVisible();
      // Дата подставлена сегодняшняя (приложение считает день в UTC).
      const today = await page.evaluate(() =>
        new Date().toISOString().slice(0, 10),
      );
      await expect(page.getByTestId('session-date-input')).toHaveValue(today);
      expect(new URL(page.url()).searchParams.get('session')).toBe('new');

      // Сохранение даёт карточку в журнале и обновляет «последнюю сессию».
      await page
        .getByTestId('session-title-input')
        .fill('Recorded from header');
      await page.getByTestId('session-submit').click();
      const card = page
        .getByTestId('session-card')
        .filter({ hasText: 'Recorded from header' });
      await expect(card).toBeVisible();
      // Флаг запроса снимается после сохранения: F5 не откроет форму снова.
      await expect(page).not.toHaveURL(/session=new/);

      await page.getByTestId('tab-overview').click();
      await expect(page.getByTestId('latest-session-card')).toContainText(
        'Recorded from header',
      );

      // Убираем тестовую сессию: журнал воркера общий с другими сценариями.
      const journal = (await (
        await page.request.get(`/api/parties/${parties!.gmId}/journal`)
      ).json()) as { sessions: { id: string; title: string }[] };
      const created = journal.sessions.find(
        (session) => session.title === 'Recorded from header',
      );
      expect(created).toBeTruthy();
      const removed = await page.request.delete(
        `/api/parties/${parties!.gmId}/journal/${created!.id}`,
      );
      expect(removed.status()).toBe(200);
    },
  );

  test(
    'deep link на новую сессию и отмена',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}?tab=journal&session=new`);
      await expect(page.getByTestId('session-title-input')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('session-title-input')).toHaveCount(0);
      // Одноразовый запрос не остаётся в адресе: F5 не откроет форму заново.
      await expect(page).not.toHaveURL(/session=new/);
      const before = await page.getByTestId('session-card').count();
      expect(before).toBeGreaterThan(0);
    },
  );

  test(
    'мастер создаёт и удаляет заметку',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);
      await page.getByTestId('tab-notes').click();
      await expect(page.getByTestId('note-card')).toHaveCount(2);

      await page.getByRole('button', { name: 'Add note' }).click();
      await page.getByTestId('doc-title-input').fill('Roster test note');
      await page
        .getByTestId('doc-body-input')
        .fill('Created by the visual suite and deleted right away.');
      await page.getByTestId('doc-submit').click();
      await expect(page.getByTestId('note-card')).toHaveCount(3);

      const card = page
        .getByTestId('note-card')
        .filter({ hasText: 'Roster test note' });
      await expect(card).toBeVisible();
      await card.getByRole('button', { name: 'Delete' }).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Delete' })
        .click();
      await expect(page.getByTestId('note-card')).toHaveCount(2);
    },
  );

  test(
    'read-only лист из стола',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);

      // Первая карточка — свой лист (ведёт в редактор), вторая — чужой
      // read-only лист стола.
      await page.getByTestId('roster-open').nth(1).click();
      await page.waitForURL(/\/tables\/[^/]+\/character\/[^/]+\/[^/]+/);
      // Из стола назад ведёт именно этот стол, а не список.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', `/tables/${parties!.gmId}`);
      await expect(page.getByTestId('party-read-only-banner')).toBeVisible();
      await expect(page.getByTestId('shared-sheet')).toBeVisible();
      // Действия read-only листа не должны выглядеть как доступные.
      await expect(
        page
          .getByTestId('shared-sheet')
          .locator('[data-readonly-disabled]')
          .first(),
      ).toBeDisabled();
      await screenshotPage(page, 'table-sheet-en.png');
    },
  );
});

test.describe('стол игрока', { tag: '@desktop' }, () => {
  test(
    'обзор без заметок мастера',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await openSeededPlayerTable(page, context, parties!.playerId);
      await expect(page.getByTestId('tab-notes')).toHaveCount(0);
      await expect(page.getByTestId('roster-card')).toHaveCount(3);
      await expect(page.getByTestId('latest-session-card')).toContainText(
        'Session 4',
      );
      const myCharacter = page.getByTestId('roster-open').first();
      await expect(myCharacter).toHaveAttribute('href', /^\/character\//);
      await expect(page.getByTestId('table-edit')).toHaveCount(0);
      await expect(page.getByTestId('table-record-session')).toHaveCount(0);
      await expect(
        page.getByTestId('roster-add-character').first(),
      ).toBeVisible();
      await expect(page.getByTestId('roster-manage-access')).toBeVisible();
      await page.getByTestId('roster-manage-access').click();
      await expect(page.getByTestId('grants-dialog')).toBeVisible();
      await expect(
        page.getByTestId('grants-dialog').getByRole('checkbox').first(),
      ).toBeChecked();
      // Доступ меняется прямо в диалоге: режим, разделы и снятие листа.
      await expect(
        page.locator('[data-testid^="grant-mode-"]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid^="grant-notes-"]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid^="grant-remove-"]').first(),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('grants-dialog')).toHaveCount(0);
      await screenshotPage(page, 'table-player-overview-en.png');
    },
  );

  test(
    'игрок не открывает заметки мастера по прямой ссылке',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.playerId}?tab=notes`);
      // Вкладки заметок у игрока нет, и deep link откатывается на обзор —
      // в состоянии и в адресе, чтобы F5 не вернул пустой экран.
      await expect(page.getByTestId('tab-notes')).toHaveCount(0);
      await expect(page.getByTestId('latest-session-card')).toBeVisible();
      await expect(page).not.toHaveURL(/tab=notes/);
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
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');
      // Тот же паттерн шага, что у создания персонажа: заголовок + «Назад»
      // справа, без второй кнопки рядом с submit.
      await expect(page.getByTestId('tables-back-tables')).toBeVisible();
      await screenshotPage(page, 'tables-new-game-en.png');

      await page.locator('[data-testid^="tables-game-"]').first().click();
      await expect(page.getByTestId('tables-step-edition')).toBeVisible();
      await expect(page.getByTestId('tables-back-games')).toBeVisible();
      await screenshotPage(page, 'tables-new-edition-en.png');

      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await expect(page.getByTestId('tables-step-details')).toBeVisible();
      await expect(page.getByTestId('tables-back-editions')).toBeVisible();
      await expect(
        page.getByTestId('tables-step-details').getByRole('link', {
          name: 'Cancel',
          exact: true,
        }),
      ).toBeVisible();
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
