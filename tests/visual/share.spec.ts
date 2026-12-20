import { expect, test, type Page } from '@playwright/test';

import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectViewMode,
  getState,
  openApp,
  prepare,
  screenshotPage,
  sheetPath,
} from './helpers';
import { readGuestShare, readSandboxAdminState } from './state';

/**
 * Не-GET запросы страницы к API: гостевой лист не должен отправлять запись
 * даже при кликах по читающим контролам.
 */
function trackApiWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    const method = request.method();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      writes.push(`${method} ${url.pathname}`);
    }
  });
  return writes;
}

/** Гостевая запись должна упираться в сервер: у гостя нет сессии. */
async function expectGuestCannotWrite(
  page: Page,
  characterId: string,
): Promise<void> {
  const response = await page.request.put(`/api/characters/${characterId}`, {
    data: { name: 'Guest write attempt' },
  });
  expect([401, 403], 'гостевая запись отклонена сервером').toContain(
    response.status(),
  );
}

/**
 * Публичная гостевая ссылка: страница без логина, баннер read-only, ввод
 * закрыт, но свёртки и история живые; недействительный токен — один экран.
 * Диалог владельца снимается отдельно: у воркера уже есть активная ссылка.
 */
test.describe('гостевая ссылка', () => {
  test(
    'desktop: лист открыт без логина и не редактируется (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.token}`);

      await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();
      await expect(page.getByTestId('shared-sheet-inert')).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
      await expect(page.getByTestId('share-button')).toHaveCount(0);
      await expect(page.getByTestId('shared-tab-history')).toHaveCount(0);

      // Гость не получает единого тумблера правки и по-блочных Add/Edit/Save.
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(
        sheet.locator(
          '[data-testid="edit-button"], [data-testid="save-button"], [data-testid="compact-stats-edit-button"]',
        ),
      ).toHaveCount(0);
      await expect(
        sheet.getByRole('button', { name: /^(Add|Добавить)\b/ }),
      ).toHaveCount(0);

      // Ввод закрыт, но интерфейс живой: все видимые textarea read-only,
      // чекбоксы/переключатели disabled.
      const editableTextareas = await sheet
        .locator('textarea')
        .evaluateAll(
          (nodes) =>
            nodes.filter(
              (node) =>
                (node as HTMLElement).offsetParent !== null &&
                !(node as HTMLTextAreaElement).readOnly,
            ).length,
        );
      expect(editableTextareas, 'видимые textarea только для чтения').toBe(0);
      const enabledToggles = await page
        .locator('button[role="checkbox"]:not([disabled])')
        .count();
      expect(enabledToggles, 'переключатели данных выключены').toBe(0);

      // Кнопки действий («Damage», «Heal», шаг очков DH) в просмотре гостя
      // скрыты или disabled; рабочими остаются только чтение-контролы с
      // ARIA-маркером раскрытия или явным `data-readonly-allow`.
      const enabledActions = await sheet
        .locator(
          'button:not([disabled]):not([aria-expanded]):not([aria-haspopup]):not([role="tab"]):not([data-readonly-allow])',
        )
        .count();
      expect(enabledActions, 'кнопки действий только для чтения').toBe(0);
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

      await expectNoRawI18nKeys(page, 'гостевая ссылка (en)');
      await screenshotPage(page, 'share-sheet-en.png');

      // D&D-чтение: аккордеоны Backstory/Notes раскрываются, поповер заметки
      // показывает значение, а поле в нём readOnly и помечено как заблокированное.
      const backstory = sheet.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(backstory).toBeEnabled();
      await expect(backstory).toHaveAttribute('aria-expanded', 'false');
      await backstory.click();
      await expect(
        sheet.getByText(/Archivist of the Emerald Spire/),
      ).toBeVisible();
      await expect(backstory).toHaveAttribute('aria-expanded', 'true');
      await backstory.click();
      await expect(backstory).toHaveAttribute('aria-expanded', 'false');

      const sheetNotes = sheet
        .locator('button[aria-expanded]:not([aria-haspopup])')
        .filter({ hasText: /^Notes$/ });
      await expect(sheetNotes, 'аккордеон Notes в Character Info').toHaveCount(
        1,
      );
      await sheetNotes.click();
      await expect(
        sheet.getByText(/Owes a favour to the Lantern Guild/),
      ).toBeVisible();
      await sheetNotes.click();

      await sheet
        .getByRole('button', { name: 'Notes for Wisdom' })
        .first()
        .click();
      const statPopover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(statPopover).toBeVisible();
      const statNote = statPopover.locator('textarea');
      await expect(statNote).toHaveValue('Observant feat bonus');
      await expect(statNote).toHaveAttribute('readonly', '');
      await expect(statNote).toHaveAttribute('data-readonly-locked', '');
      await expect(statNote).not.toBeEditable();
      await page.keyboard.press('Escape');
      await expect(statPopover).toHaveCount(0);

      // HP-заметки и трекинг — тоже заметки на листе: при sheetNotes=true
      // они читаются, поля остаются readOnly.
      await sheet
        .locator('#hit-points-card button[title="Health Notes"]')
        .click();
      const hpPopover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(hpPopover).toBeVisible();
      const hpNote = hpPopover.locator('textarea');
      await expect(hpNote).toHaveValue('Concentration: Haste');
      await expect(hpNote).toHaveAttribute('data-readonly-locked', '');
      await expect(hpNote).not.toBeEditable();
      await page.keyboard.press('Escape');
      await expect(hpPopover).toHaveCount(0);
      const hpTracking = sheet.locator('#hit-points-card textarea');
      await expect(hpTracking).toHaveValue('45 → 38 after the ambush');
      await expect(hpTracking).toHaveAttribute('readonly', '');
      await expect(hpTracking).toHaveAttribute('data-readonly-locked', '');

      // Редактирующие действия D&D в гостевом листе скрыты или disabled.
      await expect(
        sheet.getByRole('button', { name: /^(Damage|Heal|Long rest)$/ }),
      ).toHaveCount(0);
      await expect(
        sheet.getByRole('checkbox', { name: 'Multiclass' }),
      ).toBeDisabled();

      // Гость получает разрешённые ссылкой «Заметки» и «Журнал заданий»
      // только для чтения: редакторов и кнопок правки в них нет.
      await page
        .locator('header')
        .getByRole('button', { name: 'Notes', exact: true })
        .click();
      await expect(page.getByTestId('notes-tab-main')).toBeVisible();
      await expect(page.getByTestId('notes-edit')).toHaveCount(0);
      await page.getByTestId('sheet-close').click();
      await page
        .locator('header')
        .getByRole('button', { name: 'Quest Journal', exact: true })
        .click();
      await expect(page.getByTestId('shared-quest-journal')).toBeVisible();
      await expect(
        page.getByTestId('shared-quest-journal').locator('input, textarea'),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      // Сворачивание секции работает без inert (после снимка, чтобы не
      // менять его состояние).
      const companionsToggle = page
        .getByRole('button', { name: /Companions|Spell List/ })
        .first();
      await expect(
        companionsToggle,
        'на листе есть секция для сворачивания',
      ).toHaveCount(1);
      const before = await companionsToggle.getAttribute('data-state');
      await companionsToggle.click();
      await expect(companionsToggle).not.toHaveAttribute(
        'data-state',
        before ?? 'open',
      );

      await expectGuestCannotWrite(page, share!.characterId);
      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'desktop: DH1 — читающие кнопки работают, правка заблокирована (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share?.dhToken, 'нет DH-ссылки: данные не засеяны');
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.dhToken}`);
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      // «Предыстория» открывает NarrativeSheet в просмотре: редактора и
      // кнопок правки внутри нет.
      const backstory = page.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(backstory).toBeEnabled();
      await expect(backstory).toHaveAttribute('data-readonly-allow', '');
      await backstory.click();
      const backstoryDialog = page.getByRole('dialog');
      await expect(backstoryDialog).toBeVisible();
      await expect(
        backstoryDialog.getByText(/junior savant of the Ordo Calixis/),
      ).toBeVisible();
      await expect(
        backstoryDialog.getByRole('button', { name: 'Edit', exact: true }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Иконка журнала опыта открывает ExperienceLogSheet: у DH1 записей нет,
      // но пустое состояние читается, а кнопок правки нет.
      const xpLog = page.getByRole('button', { name: 'XP log' });
      await expect(xpLog).toBeEnabled();
      await expect(xpLog).toHaveAttribute('data-readonly-allow', '');
      await xpLog.click();
      const logDialog = page.getByRole('dialog');
      await expect(logDialog).toBeVisible();
      await expect(logDialog.getByText('No purchases yet.')).toBeVisible();
      await expect(
        logDialog.getByRole('button', { name: /^(Edit|Delete)/ }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      // Свёрнутая панель раскрывается обратно: обе кнопки читающие.
      await page.getByTestId('collapse-skills-panel').click();
      const expandSkills = sheet.getByRole('button', {
        name: /Skills, Talents & Traits/,
      });
      await expect(expandSkills).toBeEnabled();
      await expandSkills.click();
      await expect(page.getByTestId('collapse-skills-panel')).toBeVisible();
      await page.getByTestId('collapse-equipment-panel').click();
      const expandEquipment = sheet.getByRole('button', {
        name: /Equipment, Inventory & Corruption/,
      });
      await expect(expandEquipment).toBeEnabled();
      await expandEquipment.click();
      await expect(page.getByTestId('collapse-equipment-panel')).toBeVisible();

      // Заметка в поповере читается, но поле readOnly и помечено заблокированным.
      await page.getByRole('button', { name: 'WP - Notes' }).click();
      const popover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(popover).toBeVisible();
      const note = popover.locator('textarea');
      await expect(note).toHaveValue('Iron resolve');
      await expect(note).toHaveAttribute('readonly', '');
      await expect(note).toHaveAttribute('data-readonly-locked', '');
      await expect(note).not.toBeEditable();
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);

      // Редактирующие контролы: переключатели значений disabled, остальные
      // кнопки без читающих маркеров выключены.
      const enabledToggles = await sheet
        .locator('button[role="checkbox"]:not([disabled])')
        .count();
      expect(enabledToggles, 'переключатели значений выключены').toBe(0);
      const enabledActions = await sheet
        .locator(
          'button:not([disabled]):not([aria-expanded]):not([aria-haspopup]):not([role="tab"]):not([data-readonly-allow])',
        )
        .count();
      expect(enabledActions, 'активных кнопок действий нет').toBe(0);

      await expectGuestCannotWrite(page, share!.dhCharacterId!);
      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'desktop: DH2 — читающие кнопки работают, правка заблокирована (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share?.dh2Token, 'нет DH2-ссылки: данные не засеяны');
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.dh2Token}`);
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      const backstory = page.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(backstory).toBeEnabled();
      await backstory.click();
      const backstoryDialog = page.getByRole('dialog');
      await expect(backstoryDialog).toBeVisible();
      await expect(
        backstoryDialog.getByText(/dedicate of the Ordo Hereticus/),
      ).toBeVisible();
      await expect(
        backstoryDialog.getByRole('button', { name: 'Edit', exact: true }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      // Журнал опыта DH2: записи видны, сортировка работает, правки нет.
      const xpLog = page.getByRole('button', { name: 'XP log' });
      await expect(xpLog).toBeEnabled();
      await xpLog.click();
      const logDialog = page.getByRole('dialog');
      await expect(logDialog).toBeVisible();
      await expect(logDialog.getByTestId('experience-row')).toHaveCount(4);
      await expect(
        logDialog.getByRole('button', { name: 'Delete entry' }),
      ).toHaveCount(0);
      await expect(
        logDialog.getByRole('button', { name: 'Edit', exact: true }),
      ).toHaveCount(0);
      const sortButton = logDialog.getByRole('button', {
        name: 'Oldest first',
      });
      await expect(sortButton).toBeEnabled();
      await sortButton.click();
      await expect(
        logDialog.getByRole('button', { name: 'Newest first' }),
      ).toBeVisible();
      await page.getByTestId('sheet-close').click();

      // Свёрнутая панель навыков раскрывается обратно.
      await page.getByTestId('collapse-skills-panel').click();
      const expandSkills = sheet.getByRole('button', {
        name: /Skills, Talents & Traits/,
      });
      await expect(expandSkills).toBeEnabled();
      await expandSkills.click();
      await expect(page.getByTestId('collapse-skills-panel')).toBeVisible();

      // Заметка навыка в поповере: значение видно, поле readOnly.
      await page.getByRole('button', { name: 'Notes for Inquiry' }).click();
      const popover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(popover).toBeVisible();
      const note = popover.locator('textarea');
      await expect(note).toHaveValue('Known for the underhive');
      await expect(note).toHaveAttribute('data-readonly-locked', '');
      await expect(note).not.toBeEditable();
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);

      // Select-триггер — редактор значения: disabled и явный data-readonly-block.
      const comboboxes = sheet.locator('button[role="combobox"]');
      expect(
        await comboboxes.count(),
        'в DH2 есть выборы значений',
      ).toBeGreaterThan(0);
      await expect(comboboxes.first()).toBeDisabled();
      await expect(comboboxes.first()).toHaveAttribute(
        'data-readonly-block',
        '',
      );
      await expect(page.getByTestId('influence-increase')).toBeDisabled();
      await expect(page.getByTestId('influence-increase')).toHaveAttribute(
        'data-readonly-disabled',
        '',
      );
      await expect(page.getByTestId('insanity-points-decrease')).toBeDisabled();
      const enabledToggles = await sheet
        .locator('button[role="checkbox"]:not([disabled])')
        .count();
      expect(enabledToggles, 'переключатели значений выключены').toBe(0);

      await expectGuestCannotWrite(page, share!.dh2CharacterId!);
      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'desktop: sandbox — заметки и журнал открываются, XP не тратится',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const sandboxShare = readSandboxAdminState()?.share;
      test.skip(
        !sandboxShare?.token || !sandboxShare.characterId,
        'нет sandbox-ссылки: данные не засеяны',
      );
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${sandboxShare!.token}`);
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      // Вкладка заметки открывает NarrativeSheet только для чтения.
      const notesTab = page.getByTestId('sandbox-note-tab-notes');
      await expect(notesTab).toBeEnabled();
      await notesTab.click();
      const notesDialog = page.getByRole('dialog');
      await expect(notesDialog).toBeVisible();
      await expect(
        notesDialog.getByText(/Mira keeps a careful map of the frontier/),
      ).toBeVisible();
      await expect(
        notesDialog.getByRole('button', { name: 'Edit', exact: true }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      // Журнал покупок открывается, записи видны, удаления и правки нет.
      const journal = page.getByTestId('sandbox-journal');
      await expect(journal).toBeEnabled();
      await journal.click();
      const journalDialog = page.getByRole('dialog');
      await expect(journalDialog).toBeVisible();
      await expect(journalDialog.getByTestId('experience-row')).toHaveCount(2);
      await expect(
        journalDialog.getByRole('button', { name: /^(Edit|Delete|Remove)/ }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      // Трата XP — редактирующее действие: кнопка disabled, Add-кнопок нет.
      await expect(page.getByTestId('sandbox-spend')).toBeDisabled();
      await expect(page.getByTestId('sandbox-spend')).toHaveAttribute(
        'data-readonly-disabled',
        '',
      );
      await expect(page.getByTestId('sandbox-add-item')).toHaveCount(0);
      await expect(page.getByTestId('sandbox-add-note-tab')).toHaveCount(0);
      await expect(page.getByTestId('sandbox-add-companion')).toHaveCount(0);
      await expect(sheet.locator('input:visible')).toHaveCount(0);

      await expectGuestCannotWrite(page, sandboxShare!.characterId);
      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'desktop: права ссылки скрывают разделы, чтение остаётся',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(
        !share?.restrictedToken ||
          !share.dhRestrictedToken ||
          !share.dhPartialToken,
        'нет ссылок с ограниченными правами: данные не засеяны',
      );
      const writes = trackApiWrites(page);
      await prepare(context, { authenticated: false, language: 'en' });

      // D&D: все разделы закрыты — нет заметок, предыстории и журнала заданий,
      // но базовый лист читается (Spell List сворачивается/раскрывается).
      await openApp(page, `/share/${share!.restrictedToken}`);
      const dndSheet = page.getByTestId('shared-sheet');
      await expect(dndSheet).toBeVisible();
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Notes', exact: true }),
      ).toHaveCount(0);
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Quest Journal', exact: true }),
      ).toHaveCount(0);
      await expect(
        dndSheet.getByRole('button', { name: 'Backstory', exact: true }),
      ).toHaveCount(0);
      await expect(
        dndSheet.getByRole('button', { name: 'Notes', exact: true }),
      ).toHaveCount(0);
      await expect(
        dndSheet.getByRole('button', { name: 'Notes for Wisdom' }),
      ).toHaveCount(0);
      await expect(dndSheet.getByText('HP Tracking')).toHaveCount(0);
      await expect(
        dndSheet.locator('button[title="Health Notes"]'),
      ).toHaveCount(0);
      // Закрытые заметки не должны попадать даже в RSC-payload страницы.
      const dndHtml = await page.content();
      for (const secret of [
        'Archivist of the Emerald Spire',
        'Owes a favour to the Lantern Guild',
        'Concentration: Haste',
        'Headband of Intellect',
        'Observant feat bonus',
        'after the ambush',
        'The ink reacts to moonlight',
      ]) {
        expect(
          dndHtml,
          `закрытая заметка не уходит гостю: ${secret}`,
        ).not.toContain(secret);
      }
      const spellList = dndSheet.getByRole('button', {
        name: 'Spell List',
        exact: true,
      });
      const spellState = await spellList.getAttribute('aria-expanded');
      await spellList.click();
      await expect(spellList).not.toHaveAttribute(
        'aria-expanded',
        spellState ?? '',
      );
      await spellList.click();

      // DH1: все разделы закрыты — Backstory и заметки на листе скрыты,
      // журнал заданий в шапке скрыт, а XP log — данные листа, он остаётся.
      await openApp(page, `/share/${share!.dhRestrictedToken}`);
      const dhRestricted = page.getByTestId('shared-sheet');
      await expect(dhRestricted).toBeVisible();
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Notes', exact: true }),
      ).toHaveCount(0);
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Quest Journal', exact: true }),
      ).toHaveCount(0);
      await expect(
        dhRestricted.getByRole('button', { name: 'Backstory', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'WP - Notes' }),
      ).toHaveCount(0);
      const dhRestrictedHtml = await page.content();
      expect(dhRestrictedHtml).not.toContain('Iron resolve');
      expect(dhRestrictedHtml).not.toContain('Cortex implant');
      const xpLog = page.getByRole('button', { name: 'XP log' });
      await expect(xpLog).toBeEnabled();
      await xpLog.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('No purchases yet.')).toBeVisible();
      await page.getByTestId('sheet-close').click();
      await page.getByTestId('collapse-skills-panel').click();
      await expect(
        dhRestricted.getByRole('button', { name: /Skills, Talents & Traits/ }),
      ).toBeEnabled();
      const restrictedToggles = await dhRestricted
        .locator('button[role="checkbox"]:not([disabled])')
        .count();
      expect(restrictedToggles, 'переключатели значений выключены').toBe(0);

      // DH1 с частичными правами: заметки и предыстория открыты, заметки на
      // листе и журнал заданий закрыты.
      await openApp(page, `/share/${share!.dhPartialToken}`);
      const dhPartial = page.getByTestId('shared-sheet');
      await expect(dhPartial).toBeVisible();
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Notes', exact: true }),
      ).toBeVisible();
      await expect(
        page
          .locator('header')
          .getByRole('button', { name: 'Quest Journal', exact: true }),
      ).toHaveCount(0);
      const partialBackstory = dhPartial.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(partialBackstory).toBeEnabled();
      await partialBackstory.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(
        page.getByText(/junior savant of the Ordo Calixis/),
      ).toBeVisible();
      await page.getByTestId('sheet-close').click();
      await expect(
        page.getByRole('button', { name: 'WP - Notes' }),
      ).toHaveCount(0);
      // Разрешённые заметки (notes=true) читаются, а закрытые statNotes
      // (sheetNotes=false) не попадают в payload.
      await page
        .locator('header')
        .getByRole('button', { name: 'Notes', exact: true })
        .click();
      const partialNotesDialog = page.getByRole('dialog');
      await expect(partialNotesDialog).toBeVisible();
      await expect(
        partialNotesDialog.getByText(/Keep the sealed dossier/),
      ).toBeVisible();
      await page.getByTestId('sheet-close').click();
      const partialHtml = await page.content();
      expect(partialHtml).not.toContain('Iron resolve');
      expect(partialHtml).not.toContain('Cortex implant');

      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'mobile: гостевая ссылка (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.token}`);

      await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(
        page.locator(
          '[data-testid="edit-button"], [data-testid="save-button"], [data-testid="compact-stats-edit-button"]',
        ),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: /^(Add|Добавить)\b/ }),
      ).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'гостевая ссылка mobile (en)');
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'share-sheet-mobile-en.png');

      // Мобильный рейл живёт вне листа: его «Заметки» и «Журнал заданий»
      // открываются, хотя сам лист read-only.
      const rail = page.locator('nav');
      await rail.getByRole('button', { name: 'Notes', exact: true }).click();
      await expect(page.getByTestId('notes-tab-main')).toBeVisible();
      await expect(page.getByTestId('notes-edit')).toHaveCount(0);
      await page.getByTestId('sheet-close').click();
      await rail
        .getByRole('button', { name: 'Quest Journal', exact: true })
        .click();
      await expect(page.getByTestId('shared-quest-journal')).toBeVisible();
      await page.getByTestId('sheet-close').click();
    },
  );

  test(
    'mobile: гостевая ссылка DH — весь лист в одну колонку',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share?.dhToken, 'нет DH-ссылки: данные не засеяны');
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.dhToken}`);
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: /^(Add|Добавить)\b/ }),
      ).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'гостевая ссылка DH mobile (en)');
      await expectNoHorizontalOverflow(page);

      // Внутренний скролл `main` — отдельная беда трёхпанельного DH-листа:
      // документ может быть в порядке, а панели всё равно шире окна.
      const mainOverflow = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!(main instanceof HTMLElement)) return null;
        return main.scrollWidth - main.clientWidth;
      });
      expect(mainOverflow, 'main найден').not.toBeNull();
      expect(
        mainOverflow!,
        'main не переполнен по горизонтали',
      ).toBeLessThanOrEqual(1);

      // На телефоне гость получает тот же компактный рейл, что и владелец:
      // одна секция и переключение, а не вся простыня сразу.
      const rail = page.locator('nav [data-section-id]').first();
      await expect(rail, 'компактный рейл гостя').toBeVisible();
      await expect(page.locator('#info-section')).toBeVisible();
      await rail.click();
      await expect(page.locator('#info-section')).toBeVisible();

      await screenshotPage(page, 'share-dh-mobile-en.png');

      // Читающие кнопки DH работают и на телефоне: предыстория в info-секции...
      const backstory = page.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(backstory).toBeEnabled();
      await backstory.click();
      const backstoryDialog = page.getByRole('dialog');
      await expect(backstoryDialog).toBeVisible();
      await expect(
        backstoryDialog.getByText(/junior savant of the Ordo Calixis/),
      ).toBeVisible();
      await page.getByTestId('sheet-close').click();

      // ...и журнал опыта в секции опыта, куда переключает рейл.
      await page
        .locator('nav button[data-section-id="progression-section"]')
        .click();
      await expect(page.locator('#progression-section')).toBeVisible();
      const xpLog = page.getByRole('button', { name: 'XP log' });
      await expect(xpLog).toBeEnabled();
      await xpLog.click();
      const logDialog = page.getByRole('dialog');
      await expect(logDialog).toBeVisible();
      await expect(logDialog.getByText('No purchases yet.')).toBeVisible();
      await expect(
        logDialog.getByRole('button', { name: /^(Edit|Delete)/ }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      await expectGuestCannotWrite(page, share!.dhCharacterId!);
      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'mobile: DH2 — читающие кнопки работают (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share?.dh2Token, 'нет DH2-ссылки: данные не засеяны');
      const writes = trackApiWrites(page);

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.dh2Token}`);
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      const backstory = page.getByRole('button', {
        name: 'Backstory',
        exact: true,
      });
      await expect(backstory).toBeEnabled();
      await backstory.click();
      const backstoryDialog = page.getByRole('dialog');
      await expect(backstoryDialog).toBeVisible();
      await expect(
        backstoryDialog.getByText(/dedicate of the Ordo Hereticus/),
      ).toBeVisible();
      await page.getByTestId('sheet-close').click();

      await page
        .locator('nav button[data-section-id="progression-section"]')
        .click();
      await expect(page.locator('#progression-section')).toBeVisible();
      const xpLog = page.getByRole('button', { name: 'XP log' });
      await expect(xpLog).toBeEnabled();
      await xpLog.click();
      const logDialog = page.getByRole('dialog');
      await expect(logDialog.getByTestId('experience-row')).toHaveCount(4);
      await expect(
        logDialog.getByRole('button', { name: 'Delete entry' }),
      ).toHaveCount(0);
      await page.getByTestId('sheet-close').click();

      expect(writes, 'гостевые клики не отправляют запись').toEqual([]);
    },
  );

  test(
    'desktop: история в гостевой ссылке (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(
        !share?.historyToken,
        'нет ссылки с историей: данные не засеяны',
      );

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.historyToken}`);

      await expect(page.getByTestId('shared-tab-history')).toBeVisible();
      await page.getByTestId('shared-tab-history').click();
      await expect(page.getByTestId('shared-history')).toBeVisible();
      await expect(page.getByTestId('history-session')).toHaveCount(2);
      await expect(page.getByTestId('history-clear')).toHaveCount(0);
      await expectNoRawI18nKeys(page, 'история гостевой ссылки (en)');
      await screenshotPage(page, 'share-sheet-history-en.png');
    },
  );

  test(
    'desktop: недействительная ссылка (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${'Z'.repeat(43)}`);

      await expect(page.getByTestId('shared-link-unavailable')).toBeVisible();
      await screenshotPage(page, 'share-invalid-en.png');
    },
  );

  test(
    'desktop: диалог владельца с активной ссылкой (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const share = getState().share;
      test.skip(!share, 'нет DCS_VISUAL_DATA_DIR: ссылка не засеяна');

      await prepare(context);
      await openApp(page, sheetPath(getState().dndId));
      // Лист владельца под диалогом — в просмотре: эталон фиксирует новый вид.
      await expectViewMode(page);
      await page.getByTestId('share-button').click();

      await expect(page.getByTestId('share-dialog')).toBeVisible();
      await expect(page.getByTestId('share-revoke')).toBeVisible();
      await expect(page.getByTestId('share-permissions')).toBeVisible();
      await expect(page.getByTestId('share-save-permissions')).toBeDisabled();
      await expectNoRawI18nKeys(page, 'диалог гостевой ссылки (en)');
      await screenshotPage(page, 'share-dialog-active-en.png');
    },
  );
});
