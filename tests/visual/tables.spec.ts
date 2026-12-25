import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  firstSystemId,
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
import { fixtureInvite } from './invite-fixture';

/**
 * ─── LANDMARK: TABLES SPEC ─────────────────────────────────────────────────
 * Список столов, мастер создания, приглашение и вход по коду.
 *
 * Сценарии, которые создают столы, идут только в desktop-проекте и под
 * отдельным аккаунтом `visual-tables`: мутация общего `visual-empty` сломала
 * бы снимок первого входа в параллельном проекте. Снимки списка используют
 * воркерские аккаунты с уже посеянными столами.
 */
const INVITE_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

test.describe('столы: список', () => {
  test('/tables — en', { tag: '@fast' }, async ({ page, context }) => {
    await prepare(context);
    await openTables(page);
    await expect(page.getByTestId('party-invite')).toHaveCount(1);
    // Экспорт и архивация — только владельцу: на карточке игрока их нет.
    await expect(page.getByTestId('party-export')).toHaveCount(1);
    await expect(page.getByTestId('party-archive')).toHaveCount(1);
    // Архив живёт в /archive: в списке секции `tables-archive` нет, badge
    // ведёт во вкладку «Столы».
    await expect(page.getByTestId('tables-archive')).toHaveCount(0);
    // На «Все столы» кнопка join — в шапке; на дашборде её дубля в шапке
    // карточки «Мои столы» нет (проверяется в pages.spec).
    await expect(
      page.getByRole('button', { name: 'Join by code', exact: true }),
    ).toHaveCount(1);
    await expect(page.getByTestId('tables-join')).toBeVisible();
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
    // В пустом состоянии join только в блоке создания, не дублем в шапке.
    await expect(
      page.getByRole('button', { name: 'Join by code', exact: true }),
    ).toHaveCount(1);
    await expect(page.getByTestId('tables-archive-badge')).toHaveCount(0);
    await screenshotPage(page, 'tables-empty-en.png');
  });

  test(
    'экспорт стола — конверт 5.10 без секретов',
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
        metadata: {
          appName: string;
          kind: string;
          version: string;
          tableCount: number;
        };
        table: { name: string };
      };
      expect(payload.metadata).toMatchObject({
        appName: 'Digital Character Sheets',
        kind: 'table',
        version: '5.10',
        tableCount: 1,
      });
      expect(payload.table.name).toBeTruthy();

      const raw = JSON.stringify(payload);
      // В файле только личные данные владельца: ни участников, ни uid,
      // ни инвайта, ни legacy-полей прежних версий.
      expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
      expect(raw).not.toMatch(/"g_[0-9A-Z]{10}"/);
      expect(raw).not.toContain('ownerUid');
      expect(raw).not.toContain('invite');
      expect(raw).not.toContain('gameSystem');
    },
  );

  test(
    'Backup All — листы и owner-столы',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/tables');

      await page.getByTestId('tools-menu-trigger').click();
      await page.getByTestId('tools-backup').click();
      // Полный бэкап предупреждает о GM-заметках до скачивания.
      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('backup-confirm').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(
        /^dcs_backup_.+_\d{4}-\d{2}-\d{2}\.json$/,
      );

      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      const payload = JSON.parse(await readFile(filePath!, 'utf8')) as {
        metadata: {
          appName: string;
          kind: string;
          version: string;
          tableCount: number;
        };
        characters: unknown[];
        tables: Array<{ name: string }>;
      };
      expect(payload.metadata).toMatchObject({
        appName: 'Digital Character Sheets',
        kind: 'backup',
        version: '5.10',
      });
      // Посеянный аккаунт владеет одним столом; игрок в чужом в бэкап не идёт.
      expect(payload.metadata.tableCount).toBeGreaterThan(0);
      expect(payload.tables).toHaveLength(payload.metadata.tableCount);
      expect(Array.isArray(payload.characters)).toBe(true);

      const raw = JSON.stringify(payload);
      expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
      expect(raw).not.toContain('ownerUid');
      expect(raw).not.toContain('invite');
      expect(raw).not.toContain('gameSystem');
    },
  );
});

test.describe('вход по коду', () => {
  test(
    '/join — подтверждение (en)',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      const inviteKey = process.env.DCS_INVITE_KEY?.trim();
      test.skip(!parties, 'столы не посеяны: нет data-dir');
      test.skip(
        !inviteKey,
        'нет DCS_INVITE_KEY: производный код приглашения не вывести',
      );
      const invite = fixtureInvite(parties!.gmId, inviteKey);
      await prepare(context, { account: 'canonical' });
      await openApp(page, `/join/${invite.code}`);

      await expect(page.getByTestId('join-confirm')).toBeVisible();
      await expect(page.getByTestId('join-code-value')).toHaveValue(
        invite.formatted,
      );
      // Код разрешился в посеянный стол: превью пришло, а не 404.
      await expect(page.getByTestId('join-preview')).toBeVisible();
      await expect(page.getByTestId('join-preview')).toContainText(
        'The Glass Canyon',
      );
      // Редакция не висит одна: в мета-строке есть игра и редакция.
      await expect(page.getByTestId('join-preview-meta')).toHaveText(
        /^.+ · .+$/,
      );
      await expect(page.getByTestId('join-submit')).toBeEnabled();
      await expectNoRawI18nKeys(page, 'join (en)');
      // Код производный от id стола, а id у воркеров разные: в кадре маскируем
      // его, иначе эталон зависел бы от того, какой воркер взял файл.
      await screenshotPage(page, 'join-confirm-en.png', {
        mask: [page.getByTestId('join-code-value')],
      });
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
      // Ссылка экрана здесь не выпущена, поэтому блока «Экран стола» у
      // игрока нет вовсе.
      await expect(page.getByTestId('display-link-box')).toHaveCount(0);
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
      // Холодный вход в стол: истории нет, цель даёт родительский маршрут.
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
      // Режим доступа NPC виден на карточке, а не только внутри диалога.
      await expect(page.getByTestId('roster-npc-mode')).toHaveCount(3);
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

      // Участники: аватар, роль, дата вступления и действия.
      await page.getByTestId('tab-members').click();
      await expect(page.getByTestId('member-row')).toHaveCount(2);
      await screenshotPage(page, 'table-gm-members-en.png');

      // Настройки — отдельная GM-вкладка, а не карточка в «Участниках».
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('settings-panel')).toBeVisible();
      await screenshotPage(page, 'table-gm-settings-en.png');
    },
  );

  test(
    'NPC: тот же редактор доступа и видимость',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      // В фикстуре все свои листы мастера уже выданы PC, поэтому для письма
      // NPC создаём временный лист той же редакции и убираем его в finally.
      const detail = (await (
        await page.request.get(`/api/parties/${parties!.gmId}`)
      ).json()) as { party: { systemId: string } };
      const created = await page.request.post('/api/characters', {
        data: { systemId: detail.party.systemId, name: 'NPC Access Test' },
      });
      expect([200, 201]).toContain(created.status());
      const characterId = ((await created.json()) as { id: string }).id;

      try {
        await openApp(page, `/tables/${parties!.gmId}`);
        await page.getByTestId('roster-add-npc').click();
        await expect(page.getByTestId('npc-dialog')).toBeVisible();

        // Поля доступа появляются у выбранной строки: диалог не показывает
        // редактор для листа, который не станет NPC. Редактор свёрнут в одну
        // строку итога, поэтому сначала раскрываем его.
        await page.getByTestId(`npc-checkbox-${characterId}`).click();
        await page.getByTestId(`npc-access-${characterId}`).click();
        const modeTrigger = page.getByTestId(`npc-mode-${characterId}`);
        await expect(modeTrigger).toBeVisible();
        await expect(
          page.getByTestId(`npc-notes-${characterId}`),
        ).toBeVisible();

        // Сводка у NPC скрывает разделы так же, как у игрока.
        await modeTrigger.click();
        await page.getByRole('option', { name: 'Summary only' }).click();
        await expect(page.getByTestId(`npc-notes-${characterId}`)).toHaveCount(
          0,
        );

        // Скрытый NPC: доступ настраивается заранее, поэтому поля остаются,
        // а над ними появляется пояснение — не вместо редактора.
        await page.getByTestId(`npc-visible-${characterId}`).click();
        await expect(
          page.getByTestId(`npc-hidden-access-hint-${characterId}`),
        ).toBeVisible();
        await expect(page.getByTestId(`npc-mode-${characterId}`)).toBeVisible();

        // Возврат видимости возвращает выбор режима (он не сброшен).
        await page.getByTestId(`npc-visible-${characterId}`).click();
        await expect(modeTrigger).toContainText('Summary only');

        // Отмена не меняет состав: временный лист не стал NPC.
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(page.getByTestId('npc-dialog')).toHaveCount(0);
        await expect(page.getByTestId('roster-card')).toHaveCount(5);
      } finally {
        await page.request.delete(
          `/api/characters/${encodeURIComponent(characterId)}`,
        );
      }
    },
  );

  test(
    'раздатка: аудитория «выбранные игроки» и честная подпись',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);
      await page.getByTestId('tab-handouts').click();
      await expect(page.getByTestId('handout-card')).toHaveCount(2);

      await page.getByRole('button', { name: 'Add handout' }).click();
      await page.getByTestId('doc-title-input').fill('Audience test');
      await page
        .getByTestId('doc-body-input')
        .fill('Only the chosen player should see this handout.');

      // Пустой выбор не сохраняется: кнопка ждёт хотя бы одного игрока.
      await page.getByTestId('doc-audience-selected').click();
      await expect(page.getByTestId('doc-submit')).toBeDisabled();
      await page
        .getByTestId(/^doc-audience-member-/)
        .first()
        .click();
      await expect(page.getByTestId('doc-submit')).toBeEnabled();
      await page.getByTestId('doc-submit').click();

      const card = page
        .getByTestId('handout-card')
        .filter({ hasText: 'Audience test' });
      await expect(card).toBeVisible();
      await expect(card).toContainText('Selected (1)');

      // Сервер получил именно список участников, а не «все».
      const list = (await (
        await page.request.get(`/api/parties/${parties!.gmId}/shared`)
      ).json()) as {
        docs: { id: string; title: string; visibility: 'all' | string[] }[];
      };
      const created = list.docs.find((doc) => doc.title === 'Audience test');
      expect(created).toBeTruthy();
      expect(Array.isArray(created!.visibility)).toBe(true);
      expect((created!.visibility as string[]).length).toBe(1);

      // Убираем тестовую раздатку: вкладка общая с другими сценариями.
      const removed = await page.request.delete(
        `/api/parties/${parties!.gmId}/shared/${created!.id}`,
      );
      expect(removed.status()).toBe(200);
    },
  );

  test(
    'приглашение: пресеты доступа и уже вступившие',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      const partyUrl = `/api/parties/${parties!.gmId}`;
      const before = (await (await page.request.get(partyUrl)).json()) as {
        party: { grants: unknown[] };
      };

      await openApp(page, `/tables/${parties!.gmId}`);
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('invite-dialog')).toBeVisible();

      // Текущий доступ — полный лист: плитка выбрана, вступившие видны.
      await expect(page.getByTestId('invite-preset-full')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('invite-dialog')).toContainText(
        'Anya Petrova',
      );

      // «Без личного» убирает заметки и предысторию из сводки доступа.
      await page.getByTestId('invite-preset-noPersonal').click();
      await expect(
        page.getByTestId('invite-preset-noPersonal'),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('invite-dialog')).not.toContainText(
        'Backstory',
      );

      await expect
        .poll(async () => {
          const detail = (await (await page.request.get(partyUrl)).json()) as {
            party: {
              settings: {
                defaultGrant: { permissions: { backstory: boolean } };
              };
              grants: unknown[];
            };
          };
          return detail.party.settings.defaultGrant.permissions.backstory;
        })
        .toBe(false);

      // Настройка по умолчанию не переписывает уже выданные гранты.
      const after = (await (await page.request.get(partyUrl)).json()) as {
        party: { grants: unknown[] };
      };
      expect(after.party.grants).toEqual(before.party.grants);

      // Возвращаем пресет, чтобы не менять данные следующих сценариев.
      await page.getByTestId('invite-preset-full').click();
      await expect
        .poll(async () => {
          const detail = (await (await page.request.get(partyUrl)).json()) as {
            party: {
              settings: {
                defaultGrant: { permissions: { backstory: boolean } };
              };
            };
          };
          return detail.party.settings.defaultGrant.permissions.backstory;
        })
        .toBe(true);
      await page.getByRole('button', { name: 'Close' }).click();
    },
  );

  test(
    'приглашение: код виден после перезагрузки, отзыв и перевыпуск',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      // Свой стол под сервисным аккаунтом: отзыв и перевыпуск не должны
      // ломать посеянный код фикстуры, которым пользуются `/join` и a11y.
      await prepare(context, { account: 'tables' });
      const created = await page.request.post('/api/parties', {
        data: {
          name: 'Invite Lifecycle Campaign',
          systemId: await firstSystemId(page),
        },
      });
      expect(created.status(), 'создание временного стола').toBe(201);
      const { party } = (await created.json()) as { party: { id: string } };
      await openApp(page, `/tables/${party.id}`);
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('invite-dialog')).toBeVisible();

      // Код выпущен при создании стола и восстанавливается из производной:
      // «выпустить новый» не предлагается.
      await expect(page.getByTestId('invite-issue')).toHaveCount(0);
      await expect(page.getByTestId('invite-code')).toHaveValue(INVITE_CODE);
      const firstCode = await page.getByTestId('invite-code').inputValue();

      // Код восстанавливается из записи: закрыли и открыли — он на месте.
      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('invite-code')).toHaveValue(firstCode);
      await expect(page.getByTestId('invite-issue')).toHaveCount(0);
      await expect(page.getByTestId('invite-revoke')).toBeVisible();

      // Перевыпуск убивает старый код.
      await page.getByTestId('invite-reissue').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Reissue' })
        .click();
      await expect(page.getByTestId('invite-code')).not.toHaveValue(firstCode);
      const secondCode = await page.getByTestId('invite-code').inputValue();
      const oldJoin = await page.request.post('/api/parties/join', {
        data: { code: firstCode },
      });
      expect(oldJoin.status()).toBe(404);

      // Отзыв: код исчезает, диалог не закрывается, вход по нему — 404.
      await page.getByTestId('invite-revoke').click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Revoke code' })
        .click();
      await expect(page.getByTestId('invite-issue')).toBeVisible();
      // В диалоге стола выпуск кода — главное действие.
      await expect(page.getByTestId('invite-issue')).toHaveClass(/bg-primary/);
      await expect(page.getByTestId('invite-code')).toHaveCount(0);
      const revokedJoin = await page.request.post('/api/parties/join', {
        data: { code: secondCode },
      });
      expect(revokedJoin.status()).toBe(404);

      await page.getByRole('button', { name: 'Close' }).click();
    },
  );

  test(
    'именные приглашения: выпуск, статус и отзыв',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.gmId}`);
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('named-invites')).toBeVisible();
      // Вступившие участники — отдельный блок, а не строки именных приглашений.
      await expect(page.getByTestId('invite-dialog')).toContainText(
        'Already joined',
      );
      await expect(page.getByTestId('invite-dialog')).toContainText(
        'Anya Petrova',
      );

      await page.getByTestId('named-invite-label').fill('Аня');
      await page.getByTestId('named-invite-create').click();
      const codeInput = page.getByTestId('named-invite-code');
      await expect(codeInput).toHaveValue(INVITE_CODE);
      const code = await codeInput.inputValue();
      const row = page
        .getByTestId('named-invite-row')
        .filter({ hasText: 'Аня' });
      await expect(row).toContainText('Waiting');
      await expect(page.getByTestId('named-invite-copy')).toBeVisible();

      // Код показывается один раз: после закрытия и открытия диалога его нет,
      // а активное приглашение осталось в списке.
      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('named-invite-code')).toHaveCount(0);
      const reopened = page
        .getByTestId('named-invite-row')
        .filter({ hasText: 'Аня' });
      await expect(reopened).toContainText('Waiting');

      // Отзыв: код не вступает (API 404), а терминальная строка
      // исчезает из UI сразу и не возвращается после переоткрытия диалога.
      // API при этом ещё отдаёт запись со статусом revoked (retention 7 дней).
      await reopened.getByTestId('named-invite-revoke').click();
      await expect(page.getByTestId('named-invite-row')).toHaveCount(0);
      await expect(page.getByTestId('named-invite-list')).toHaveCount(0);
      const join = await page.request.post('/api/parties/join', {
        data: { code },
      });
      expect(join.status()).toBe(404);

      const listed = await page.request.get(
        `/api/parties/${parties!.gmId}/invites`,
      );
      expect(listed.ok()).toBe(true);
      expect(await listed.json()).toMatchObject({
        invites: [{ label: 'Аня', status: 'revoked' }],
      });

      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('named-invite-row')).toHaveCount(0);
      await expect(page.getByTestId('named-invite-list')).toHaveCount(0);
      await page.getByRole('button', { name: 'Close' }).click();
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

      // Дублирующей кнопки «К столам» в контенте нет: навигацию держит одна
      // стрелка в шапке; после холодного входа она ведёт к родителю `/tables`,
      // а в тёплом сценарии — по истории (см. проверки возврата из листа).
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
    'P0-010: стрелка стола из дашборда ведёт обратно в дашборд',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, '/');
      const cards = page.getByTestId('party-card');
      await expect(cards.first()).toBeVisible();
      await cards.first().locator('a').first().click();
      await expect(page).toHaveURL(/\/tables\/[^/?]+/);

      // Пришли из дашборда — Back ведёт туда, откуда пришли, а не в /tables:
      // иначе стрелка расходилась бы с браузерной кнопкой «назад».
      const back = page.getByRole('link', { name: 'Back', exact: true });
      await expect(back).toHaveAttribute('href', '/');
      await back.click();
      await expect(page).toHaveURL(/\/$/);
      await expect(
        page.getByRole('heading', { name: 'My Games', level: 1 }),
      ).toBeVisible();

      // После возврата стрелка не ведёт «вперёд»: на дашборде её нет, а новый
      // вход в стол снова даёт целью дашборд.
      await expect(back).toHaveCount(0);
      await cards.first().locator('a').first().click();
      await expect(page).toHaveURL(/\/tables\/[^/?]+/);
      await expect(back).toHaveAttribute('href', '/');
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
      const noteMarkdown =
        '## План сессии\n\n- Проверить мост\n- Найти культистов';
      await page.getByTestId('doc-body-input').fill(noteMarkdown);
      // Предпросмотр в том же попапе: Markdown рендерится до сохранения.
      await page.getByTestId('doc-preview-toggle').click();
      const preview = page.getByTestId('doc-preview');
      await expect(preview.locator('h2')).toHaveText('План сессии');
      await expect(preview.locator('li')).toHaveCount(2);
      await page.getByTestId('doc-preview-toggle').click();
      await expect(page.getByTestId('doc-preview')).toHaveCount(0);
      await page.getByTestId('doc-submit').click();
      await expect(page.getByTestId('note-card')).toHaveCount(3);

      const card = page
        .getByTestId('note-card')
        .filter({ hasText: 'Roster test note' });
      await expect(card).toBeVisible();
      // Карточка заметки рендерит Markdown, как у игроков, а не plain-text.
      const cardBody = card.getByTestId('note-body');
      await expect(cardBody.locator('h2')).toHaveText('План сессии');
      await expect(cardBody.locator('li')).toHaveCount(2);

      // Всплывающее окно просмотра: тот же Markdown и переход в правку.
      await card.getByTestId('doc-view').click();
      const viewDialog = page.getByTestId('doc-view-dialog');
      await expect(viewDialog).toBeVisible();
      await expect(viewDialog.getByTestId('doc-view-title')).toHaveText(
        'Roster test note',
      );
      const viewBody = viewDialog.getByTestId('doc-view-body');
      await expect(viewBody.locator('h2')).toHaveText('План сессии');
      await expect(viewBody.locator('li')).toHaveCount(2);
      await screenshotPage(page, 'table-gm-note-view-en.png', {
        maskAvatar: false,
      });
      await viewDialog.getByTestId('doc-view-edit').click();
      await expect(page.getByTestId('doc-title-input')).toHaveValue(
        'Roster test note',
      );
      await expect(page.getByTestId('doc-body-input')).toHaveValue(
        noteMarkdown,
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('doc-view-dialog')).toHaveCount(0);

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
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();
      // Read-only лист не получает единого тумблера правки и Add/Edit/Save.
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(
        sheet.locator(
          '[data-testid="edit-button"], [data-testid="save-button"], [data-testid="compact-stats-edit-button"]',
        ),
      ).toHaveCount(0);
      await expect(
        sheet.getByRole('button', { name: /^(Add|Добавить)\b/ }),
      ).toHaveCount(0);
      // Ввод и действия read-only листа скрыты или disabled; на конкретный
      // атрибут не завязываемся, проверяем отсутствие активных контролов.
      const enabledActions = await sheet
        .locator(
          'button:not([disabled]):not([aria-expanded]):not([aria-haspopup]):not([role="tab"]):not([data-readonly-allow])',
        )
        .count();
      expect(enabledActions, 'кнопки действий только для чтения').toBe(0);
      const enabledToggles = await sheet
        .locator('button[role="checkbox"]:not([disabled])')
        .count();
      expect(enabledToggles, 'переключатели данных выключены').toBe(0);
      const editableFields = await sheet
        .locator(
          'input:not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]):visible, textarea:not([readonly]):visible, select:not([disabled]):visible',
        )
        .count();
      expect(editableFields, 'видимые поля ввода только для чтения').toBe(0);
      const markedReadonly = sheet.locator('[data-readonly-disabled]');
      if ((await markedReadonly.count()) > 0) {
        expect(
          await markedReadonly.evaluateAll(
            (nodes) =>
              nodes.filter((node) => !node.hasAttribute('disabled')).length,
          ),
          'помеченные read-only контролы disabled',
        ).toBe(0);
      }
      await screenshotPage(page, 'table-sheet-en.png');

      // Читающие кнопки в столовом read-only листе работают так же, как в
      // гостевой ссылке: аккордеон предыстории раскрывается и закрывается.
      const partyBackstory = sheet.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(partyBackstory).toBeEnabled();
      await partyBackstory.click();
      await expect(partyBackstory).toHaveAttribute('aria-expanded', 'true');
      await partyBackstory.click();
      await expect(partyBackstory).toHaveAttribute('aria-expanded', 'false');
    },
  );

  test(
    'вкладка «Персонажи» восстанавливается после листа',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');
      const tablePathname = `/tables/${parties!.gmId}`;

      await prepare(context);
      await openApp(page, tablePathname);
      await expect(page.getByTestId('latest-session-card')).toBeVisible();

      // Вкладка — часть URL и места, но переключение заменяет запись, а не
      // плодит шаги: иначе Back из листа вёл бы на обзор, а не на вкладку.
      const tableEntry = await page.evaluate(() => window.history.length);
      await page.getByTestId('tab-characters').click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === tablePathname &&
          url.searchParams.get('tab') === 'characters',
      );
      await expect(page.getByTestId('roster-card')).toHaveCount(5);
      expect(await page.evaluate(() => window.history.length)).toBe(tableEntry);

      // Read-only лист участника со вкладки «Персонажи»: Back возвращает ту же
      // вкладку, а не обзор стола и не /tables.
      await page.getByTestId('roster-open').nth(1).click();
      await page.waitForURL(/\/tables\/[^/]+\/character\/[^/]+\/[^/]+/);
      const back = page.getByRole('link', { name: 'Back', exact: true });
      await expect(back).toHaveAttribute(
        'href',
        `${tablePathname}?tab=characters`,
      );
      await back.click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === tablePathname &&
          url.searchParams.get('tab') === 'characters',
      );
      await expect(page.getByTestId('tab-characters')).toHaveAttribute(
        'data-state',
        'active',
      );
      await expect(page.getByTestId('roster-card')).toHaveCount(5);

      // После возврата стрелка не ведёт «вперёд» на лист: холодный вход в
      // стол даёт целью родителя `/tables`.
      await expect(back).toHaveAttribute('href', '/tables');

      // Свой лист открывается в `/character/<id>`: стрелка и браузерная
      // «назад» совпадают и возвращают вкладку.
      await page.getByTestId('roster-open').first().click();
      await page.waitForURL((url) => url.pathname.startsWith('/character/'));
      await expect(back).toHaveAttribute(
        'href',
        `${tablePathname}?tab=characters`,
      );
      await page.goBack();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === tablePathname &&
          url.searchParams.get('tab') === 'characters',
      );
      await expect(page.getByTestId('tab-characters')).toHaveAttribute(
        'data-state',
        'active',
      );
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
      // Вход в доступ один — кнопка шапки ростера; на карточке его нет.
      await expect(page.getByTestId('roster-manage-access')).toHaveCount(0);
      await page.getByTestId('roster-add-character').first().click();
      await expect(page.getByTestId('grants-dialog')).toBeVisible();
      await expect(
        page.getByTestId('grants-dialog').getByRole('checkbox').first(),
      ).toBeChecked();
      // Доступ меняется прямо в диалоге: режим, разделы и снятие листа.
      // Редактор свёрнут в строку итога, раскрываем его один раз.
      await expect(page.locator('[data-testid^="grant-mode-"]')).toHaveCount(0);
      await page.locator('[data-testid^="grant-access-"]').first().click();
      await expect(
        page.locator('[data-testid^="grant-mode-"]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid^="grant-notes-"]').first(),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid^="grant-remove-"]').first(),
      ).toBeVisible();

      // «Только сводка» не обещает разделов: чекбоксы скрыты. Возврат на
      // полный лист восстанавливает прежний выбор, а не сбрасывает его.
      const modeTrigger = page.locator('[data-testid^="grant-mode-"]').first();
      await modeTrigger.click();
      await page.getByRole('option', { name: 'Summary only' }).click();
      await expect(page.locator('[data-testid^="grant-notes-"]')).toHaveCount(
        0,
      );
      await modeTrigger.click();
      await page.getByRole('option', { name: 'Full sheet' }).click();
      await expect(
        page.locator('[data-testid^="grant-notes-"]').first(),
      ).toBeChecked();

      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('grants-dialog')).toHaveCount(0);

      // Снятие своего листа — с карточки и с подтверждением; отмена оставляет
      // грант, поэтому сценарий не меняет эталонный состав стола.
      await page.getByTestId('roster-remove-character').click();
      await expect(page.getByTestId('roster-remove-confirm')).toBeVisible();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Cancel', exact: true })
        .click();
      await expect(page.getByTestId('roster-remove-confirm')).toHaveCount(0);
      await expect(page.getByTestId('roster-card')).toHaveCount(3);
      // Активной ссылки нет — блока «Экран стола» у игрока нет.
      await expect(page.getByTestId('display-link-box')).toHaveCount(0);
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

  test(
    'раздатки: игрок видит общий бейдж без аудитории',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await openSeededPlayerTable(page, context, parties!.playerId);
      await page.getByTestId('tab-handouts').click();
      const cards = page.getByTestId('handout-card');
      await expect(cards.first()).toBeVisible();
      const count = await cards.count();
      expect(count, 'игроку открыты раздатки').toBeGreaterThan(0);
      for (let index = 0; index < count; index += 1) {
        // Общий бейдж: аудитория («Все»/«Выбранные (N)») — только у мастера.
        await expect(cards.nth(index)).toContainText('You have access');
      }
      const panel = page.getByTestId('handouts-panel');
      await expect(panel).not.toContainText('Everyone');
      await expect(panel).not.toContainText('Selected (');

      // API игрока не отдаёт visibility вовсе (allowlist), а не пустой список.
      const list = await page.request.get(
        `/api/parties/${parties!.playerId}/shared`,
      );
      expect(list.ok(), 'список раздаток игрока').toBe(true);
      const body = (await list.json()) as {
        docs: Array<Record<string, unknown>>;
      };
      expect(body.docs.length).toBeGreaterThan(0);
      for (const doc of body.docs) {
        expect(doc).not.toHaveProperty('visibility');
      }

      await expectNoRawI18nKeys(page, 'раздатки игрока (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'раздатки игрока: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'table-player-handouts-en.png', {
        maskAvatar: false,
      });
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
      // В мастере стрелки шапки нет: «назад» у шага свой, иначе на экране
      // две кнопки с разными целями. Тот же паттерн шага, что у создания
      // персонажа: заголовок + «Назад» справа, без второй кнопки у submit.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByTestId('tables-back-tables')).toBeVisible();
      const wizardEntry = await page.evaluate(() => window.history.length);
      await screenshotPage(page, 'tables-new-game-en.png');

      // Шаги мастера живут в URL и переживают F5; переходы вперёд заменяют
      // запись, а не плодят шаги истории.
      await page.locator('[data-testid^="tables-game-"]').first().click();
      await expect(page).toHaveURL(/\/tables\/new\?game=/);
      await expect(page.getByTestId('tables-step-edition')).toBeVisible();
      await expect(page.getByTestId('tables-back-games')).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      expect(await page.evaluate(() => window.history.length)).toBe(
        wizardEntry,
      );
      await page.reload();
      await expect(page.getByTestId('tables-step-edition')).toBeVisible();
      await screenshotPage(page, 'tables-new-edition-en.png');

      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await expect(page).toHaveURL(/\/tables\/new\?game=.*&edition=/);
      await expect(page.getByTestId('tables-step-details')).toBeVisible();
      await expect(page.getByTestId('tables-back-editions')).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      expect(await page.evaluate(() => window.history.length)).toBe(
        wizardEntry,
      );
      await page.reload();
      await expect(page.getByTestId('tables-step-details')).toBeVisible();
      await expect(
        page.getByTestId('tables-step-details').getByRole('link', {
          name: 'Cancel',
          exact: true,
        }),
      ).toBeVisible();

      // Назад ведёт на предыдущий шаг каноническим URL; затем снова в детали.
      await page.getByTestId('tables-back-editions').click();
      await expect(page).toHaveURL(/\/tables\/new\?game=/);
      await expect(page).not.toHaveURL(/edition=/);
      await expect(page.getByTestId('tables-step-edition')).toBeVisible();
      await page.getByTestId('tables-back-games').click();
      await expect(page).toHaveURL(/\/tables\/new$/);
      await expect(page.getByTestId('tables-step-game')).toBeVisible();
      expect(await page.evaluate(() => window.history.length)).toBe(
        wizardEntry,
      );
      await page.locator('[data-testid^="tables-game-"]').first().click();
      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await expect(page.getByTestId('tables-step-details')).toBeVisible();

      // Старт — лист, все четыре раздела сняты, ручной режим;
      // пресеты меняют набор одним кликом, подсказка объясняет «пожелание».
      await expect(page.getByTestId('table-default-notes-new')).toHaveAttribute(
        'data-state',
        'unchecked',
      );
      await expect(
        page.getByTestId('table-default-sheetNotes-new'),
      ).toHaveAttribute('data-state', 'unchecked');
      await expect(
        page.getByTestId('table-default-backstory-new'),
      ).toHaveAttribute('data-state', 'unchecked');
      await expect(
        page.getByTestId('table-default-quests-new'),
      ).toHaveAttribute('data-state', 'unchecked');
      await expect(
        page.getByTestId('table-default-preset-manual'),
      ).toBeVisible();
      await expect(page.getByTestId('table-default-access')).toContainText(
        'not a requirement for the player',
      );

      await page.getByTestId('table-default-preset-full').click();
      for (const key of ['notes', 'sheetNotes', 'backstory', 'quests']) {
        await expect(
          page.getByTestId(`table-default-${key}-new`),
        ).toHaveAttribute('data-state', 'checked');
      }
      await expect(page.getByTestId('table-default-preset-manual')).toHaveCount(
        0,
      );
      await page.getByTestId('table-default-preset-visitingCard').click();
      await expect(page.getByTestId('table-default-mode-new')).toContainText(
        'Summary only',
      );
      await page.getByTestId('table-default-preset-noPersonal').click();
      await expect(page.getByTestId('table-default-notes-new')).toHaveAttribute(
        'data-state',
        'unchecked',
      );
      await expect(
        page.getByTestId('table-default-backstory-new'),
      ).toHaveAttribute('data-state', 'unchecked');
      await expect(
        page.getByTestId('table-default-sheetNotes-new'),
      ).toHaveAttribute('data-state', 'checked');
      await expect(
        page.getByTestId('table-default-quests-new'),
      ).toHaveAttribute('data-state', 'checked');
      // Ручная настройка: снимаем оставшиеся два раздела — снова «Вручную».
      await page.getByTestId('table-default-sheetNotes-new').click();
      await page.getByTestId('table-default-quests-new').click();
      await expect(
        page.getByTestId('table-default-preset-manual'),
      ).toBeVisible();

      await page.getByTestId('table-name-input').fill('Visual Campaign');
      await page
        .getByTestId('table-description-input')
        .fill('A table created for the screenshot suite.');
      await screenshotPage(page, 'tables-new-details-en.png');

      await page.getByTestId('table-create-submit').click();
      const createdCard = page.getByTestId('table-created');
      await expect(createdCard).toBeVisible();
      await expect(createdCard).toContainText(
        'A table created for the screenshot suite.',
      );
      // Созданный экран — обычное место: стрелка шапки снова появляется и
      // ведёт на исходную страницу (при холодном входе — к родителю `/tables`),
      // а не обратно в мастер.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');
      await expect(page.getByTestId('invite-code')).toHaveValue(INVITE_CODE);
      await expect(page.getByTestId('invite-qr')).toBeVisible();
      // Одна primary-кнопка на карточку: «Open the table» главная, выпуск
      // нового кода — вторичное действие (outline).
      await expect(
        createdCard.locator('button.bg-primary, a.bg-primary'),
      ).toHaveCount(1);
      await expect(page.getByTestId('table-created-open')).toHaveClass(
        /bg-primary/,
      );
      await expect(page.getByTestId('invite-issue')).not.toHaveClass(
        /bg-primary/,
      );
      await expect(page.getByTestId('invite-issue')).toHaveClass(
        /bg-background/,
      );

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
      // «Открыть стол» заменил запись подтверждения: Back со стола ведёт к
      // origin/родителю, а не обратно на экран создания с локальным состоянием.
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveAttribute('href', '/tables');
      // Новый стол без сессий: в Latest session одно пустое сообщение.
      const emptyLatest = page.getByTestId('latest-session-card');
      await expect(emptyLatest).toBeVisible();
      await expect(emptyLatest).toContainText('No sessions yet');
      await expect(emptyLatest).not.toContainText('Last session:');
      expect(
        await emptyLatest.evaluate(
          (element) =>
            ((element.textContent ?? '').match(/No sessions yet/g) ?? [])
              .length,
        ),
        'дубль пустого состояния Latest session',
      ).toBe(1);
      await page.getByTestId('table-invite').click();
      await expect(page.getByTestId('invite-dialog')).toBeVisible();
      // Код, выпущенный при создании, восстанавливается и виден сразу:
      // перевыпускать его, чтобы увидеть, не нужно.
      await expect(page.getByTestId('invite-code')).toHaveValue(INVITE_CODE);
      await expect(page.getByTestId('invite-issue')).toHaveCount(0);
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
    'шаги мастера не плодят записи, Back ведёт на исходную страницу',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'tables' });
      await openApp(page, '/tables');
      await expect(
        page.getByRole('heading', { name: 'My Tables', level: 1 }),
      ).toBeVisible();

      // В мастер пришли из /tables: он и будет исходной страницей.
      await page.getByTestId('tables-new').click();
      await expect(page).toHaveURL(/\/tables\/new$/);
      await expect(
        page.getByRole('link', { name: 'Back', exact: true }),
      ).toHaveCount(0);
      const wizardEntry = await page.evaluate(() => window.history.length);

      // Шаги вперёд и назад заменяют одну запись мастера.
      await page.locator('[data-testid^="tables-game-"]').first().click();
      await expect(page).toHaveURL(/\/tables\/new\?game=/);
      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await expect(page).toHaveURL(/\/tables\/new\?game=.*&edition=/);
      expect(await page.evaluate(() => window.history.length)).toBe(
        wizardEntry,
      );
      await page.getByTestId('tables-back-editions').click();
      await expect(page).toHaveURL(/\/tables\/new\?game=/);
      await page.getByTestId('tables-back-games').click();
      await expect(page).toHaveURL(/\/tables\/new$/);
      expect(await page.evaluate(() => window.history.length)).toBe(
        wizardEntry,
      );

      // Browser Back после шагов ведёт на исходную страницу, а не на шаг
      // мастера: в истории осталась одна запись мастера.
      await page.goBack();
      await expect(page).toHaveURL(/\/tables$/);
      await expect(
        page.getByRole('heading', { name: 'My Tables', level: 1 }),
      ).toBeVisible();

      // Back первого шага — back-like: возвращает по истории туда, откуда
      // пришли, и не добавляет запись (проверяем по длине истории).
      const beforeFirstBack = await page.evaluate(() => window.history.length);
      await page.getByTestId('tables-new').click();
      await expect(page).toHaveURL(/\/tables\/new$/);
      await page.getByTestId('tables-back-tables').click();
      await expect(page).toHaveURL(/\/tables$/);
      expect(await page.evaluate(() => window.history.length)).toBe(
        beforeFirstBack,
      );

      // Созданный экран: стрелка шапки ведёт на исходную страницу /tables и
      // возвращает туда шагом по истории.
      await page.getByTestId('tables-new').click();
      await page.locator('[data-testid^="tables-game-"]').first().click();
      await page.locator('[data-testid^="tables-edition-"]').first().click();
      await page.getByTestId('table-name-input').fill('Wizard Back Campaign');
      await page.getByTestId('table-create-submit').click();
      await expect(page.getByTestId('table-created')).toBeVisible();
      await expect(page).toHaveURL(/\/tables\/new\?game=.*&edition=/);
      const back = page.getByRole('link', { name: 'Back', exact: true });
      await expect(back).toHaveAttribute('href', '/tables');
      await back.click();
      await expect(page).toHaveURL(/\/tables$/);
      await expect(
        page.getByRole('heading', { name: 'My Tables', level: 1 }),
      ).toBeVisible();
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
    'участники: аватар, роль и выход игрока',
    { tag: ['@fast'] },
    async ({ page, context, browser }) => {
      await prepare(context, { account: 'tables' });
      const gamesResponse = await page.request.get('/api/games');
      const games = (await gamesResponse.json()) as {
        games: { editions: { id: string }[] }[];
      };
      const systemId = games.games[0]!.editions[0]!.id;
      const created = await page.request.post('/api/parties', {
        data: { name: 'Leave Campaign', systemId },
      });
      expect(created.status()).toBe(201);
      const { party, invite } = (await created.json()) as {
        party: { id: string };
        invite: { code: string };
      };

      const joinerContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      try {
        const joinerPage = await joinerContext.newPage();
        const joiner = await registerAccount(
          joinerPage,
          'tables-leave',
          'Leave Tester',
        );
        await signInViaUI(joinerPage, joiner);
        await joinerPage.goto(`/join/${invite.code}`);
        await joinerPage.getByTestId('join-submit').click();
        await joinerPage.waitForURL(new RegExp(`/tables/${party.id}`));

        await openApp(joinerPage, `/tables/${party.id}`);
        await joinerPage.getByTestId('tab-members').click();
        const rows = joinerPage.getByTestId('member-row');
        await expect(rows).toHaveCount(2);
        const own = rows.filter({
          has: joinerPage.getByTestId('member-leave'),
        });
        await expect(own).toContainText('you');
        await expect(own).toContainText('Joined');
        await expect(own.locator('[data-testid="user-avatar"]')).toBeVisible();

        // Выход: подтверждение, редирект к списку столов, доступ снят.
        await joinerPage.getByTestId('member-leave').click();
        await joinerPage
          .getByRole('alertdialog')
          .getByTestId('member-action-confirm')
          .click();
        await joinerPage.waitForURL(/\/tables(\?|$)/, { timeout: 30_000 });

        const after = await page.request.get(`/api/parties/${party.id}`);
        const detail = (await after.json()) as {
          party: { memberCount: number };
        };
        expect(detail.party.memberCount).toBe(1);
      } finally {
        await joinerContext.close();
      }
    },
  );

  test(
    'мастер убирает участника',
    { tag: ['@fast'] },
    async ({ page, context, browser }) => {
      await prepare(context, { account: 'tables' });
      const gamesResponse = await page.request.get('/api/games');
      const games = (await gamesResponse.json()) as {
        games: { editions: { id: string }[] }[];
      };
      const systemId = games.games[0]!.editions[0]!.id;
      const created = await page.request.post('/api/parties', {
        data: { name: 'Remove Campaign', systemId },
      });
      const { party, invite } = (await created.json()) as {
        party: { id: string };
        invite: { code: string };
      };

      const joinerContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      try {
        const joinerPage = await joinerContext.newPage();
        const joiner = await registerAccount(
          joinerPage,
          'tables-remove',
          'Remove Tester',
        );
        await signInViaUI(joinerPage, joiner);
        await joinerPage.goto(`/join/${invite.code}`);
        await joinerPage.getByTestId('join-submit').click();
        await joinerPage.waitForURL(new RegExp(`/tables/${party.id}`));

        await openApp(page, `/tables/${party.id}`);
        await page.getByTestId('tab-members').click();
        await expect(page.getByTestId('member-row')).toHaveCount(2);
        await page.getByTestId('member-remove').click();
        await page
          .getByRole('alertdialog')
          .getByTestId('member-action-confirm')
          .click();
        await expect(page.getByTestId('member-row')).toHaveCount(1);

        const after = await page.request.get(`/api/parties/${party.id}`);
        const detail = (await after.json()) as {
          party: { memberCount: number };
        };
        expect(detail.party.memberCount).toBe(1);
        // Убранный игрок не видит стол.
        const lost = await joinerPage.request.get(`/api/parties/${party.id}`);
        expect(lost.status()).toBe(404);
      } finally {
        await joinerContext.close();
      }
    },
  );

  test(
    'настройки: скрытие раздаток/журнала и чужих персонажей',
    { tag: ['@fast'] },
    async ({ page, context, browser }) => {
      const parties = getState().parties;
      const inviteKey = process.env.DCS_INVITE_KEY?.trim();
      test.skip(!parties, 'столы не посеяны: нет data-dir');
      test.skip(
        !inviteKey,
        'нет DCS_INVITE_KEY: производный код приглашения не вывести',
      );

      await prepare(context);
      const partyUrl = `/api/parties/${parties!.gmId}`;
      // Вступающий идёт по посеянному коду фикстуры: перевыпуск здесь
      // инвалидировал бы код, которым пользуются `/join` и a11y.
      const { code } = fixtureInvite(parties!.gmId, inviteKey);

      const joinerContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      let joinerMemberId: string | null = null;
      try {
        const joinerPage = await joinerContext.newPage();
        const joiner = await registerAccount(
          joinerPage,
          'tables-settings',
          'Settings Tester',
        );
        await signInViaUI(joinerPage, joiner);
        await joinerPage.goto(`/join/${code}`);
        await joinerPage.getByTestId('join-submit').click();
        await joinerPage.waitForURL(
          new RegExp(`/tables/${parties!.gmId}.*welcome=1`),
        );

        await openApp(page, `/tables/${parties!.gmId}`);
        await page.getByTestId('tab-settings').click();
        await expect(page.getByTestId('settings-panel')).toBeVisible();
        await page.getByTestId('settings-playersSeeHandouts').click();
        await page.getByTestId('settings-playersSeeJournal').click();
        await page.getByTestId('settings-playersSeeOtherCharacters').click();
        await page.getByTestId('settings-save').click();
        await expect
          .poll(async () => {
            const detail = (await (
              await page.request.get(partyUrl)
            ).json()) as {
              party: {
                settings: {
                  playersSeeHandouts: boolean;
                  playersSeeJournal: boolean;
                  playersSeeOtherCharacters: boolean;
                };
              };
            };
            return detail.party.settings;
          })
          .toMatchObject({
            playersSeeHandouts: false,
            playersSeeJournal: false,
            playersSeeOtherCharacters: true,
          });

        // Игрок: вкладок нет, прямой deep link откатывается на обзор.
        const joinerDetail = await joinerPage.request.get(partyUrl);
        expect(joinerDetail.status()).toBe(200);
        const joinerBody = (await joinerDetail.json()) as {
          members: { id: string; self?: boolean }[];
        };
        joinerMemberId =
          joinerBody.members.find((member) => member.self)?.id ?? null;
        await openApp(joinerPage, `/tables/${parties!.gmId}?tab=handouts`);
        await expect(joinerPage.getByTestId('tab-handouts')).toHaveCount(0);
        await expect(joinerPage.getByTestId('tab-journal')).toHaveCount(0);
        await expect(joinerPage.getByTestId('tab-settings')).toHaveCount(0);
        await expect(joinerPage.getByTestId('tab-overview')).toHaveAttribute(
          'data-state',
          'active',
        );
        await expect(joinerPage.getByTestId('roster-grid')).toBeVisible();

        // Чужой PC виден витриной: без кнопки «Открыть лист». Сначала
        // сверяем API, затем ждём карточку в UI: ростер подтягивается
        // отдельным запросом и под нагрузкой может прийти на кадр позже.
        const rosterApi = await joinerPage.request.get(
          `/api/parties/${parties!.gmId}/characters`,
        );
        expect(rosterApi.status()).toBe(200);
        const rosterBody = (await rosterApi.json()) as {
          characters: { characterName: string | null; mode: string }[];
        };
        expect(
          rosterBody.characters.some(
            (entry) => entry.characterName === 'Seraphina Vael',
          ),
        ).toBe(true);

        const foreignCard = joinerPage
          .getByTestId('roster-card')
          .filter({ hasText: 'Seraphina Vael' });
        await expect
          .poll(async () => foreignCard.count(), { timeout: 30_000 })
          .toBe(1);
        await expect(
          foreignCard.getByTestId('roster-summary-only'),
        ).toBeVisible();
        await expect(foreignCard.getByTestId('roster-open')).toHaveCount(0);

        const deniedHandouts = await joinerPage.request.get(
          `/api/parties/${parties!.gmId}/shared`,
        );
        expect(deniedHandouts.status()).toBe(403);
        const deniedJournal = await joinerPage.request.get(
          `/api/parties/${parties!.gmId}/journal`,
        );
        expect(deniedJournal.status()).toBe(403);
      } finally {
        // Возвращаем настройки и состав участников; посеянный общий код
        // фикстуры не трогаем — им пользуются `/join` и a11y. Через страницу,
        // а не request-контекст: браузерный fetch несёт Origin, который
        // проверяет CSRF-гейт мутаций.
        await page.evaluate(
          async ({ partyUrl: url, memberId }) => {
            await fetch(url, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                settings: {
                  playersSeeRoster: true,
                  playersSeeOtherCharacters: false,
                  playersSeeHandouts: true,
                  playersSeeJournal: true,
                  defaultGrant: {
                    mode: 'sheet',
                    permissions: {
                      notes: true,
                      sheetNotes: true,
                      backstory: true,
                      quests: true,
                    },
                  },
                },
              }),
            });
            if (memberId) {
              await fetch(`${url}/members/${memberId}`, { method: 'DELETE' });
            }
          },
          {
            partyUrl,
            memberId: joinerMemberId,
          },
        );
        await joinerContext.close();
      }
    },
  );

  test(
    'архивный стол: настройки только для чтения',
    { tag: ['@fast'] },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, `/tables/${parties!.archivedGmId}`);
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('settings-panel')).toBeVisible();
      await expect(
        page.getByTestId('settings-playersSeeRoster'),
      ).toBeDisabled();
      await expect(page.getByTestId('settings-save')).toBeDisabled();
    },
  );

  test(
    'неверный код не вступает',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'tables' });
      // Превью несуществующего кода отвечает 404, и `networkidle` на этой
      // странице не наступает (роутер продолжает префетч ссылок). Ждём
      // готовности карточки: дальше проверяем поведение кнопки, не сеть.
      await page.goto('/join/ZZZZZZZZ', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('join-confirm')).toBeVisible();

      await page.getByTestId('join-submit').click();
      await expect(page.getByTestId('join-error')).toBeVisible();
      await expect(page.getByTestId('join-error')).toContainText(
        'invalid or has expired',
      );
    },
  );
});
