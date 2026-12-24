import { expect, test, type Page } from '@playwright/test';

import {
  expectViewMode,
  gameCharacterId,
  leaveEditMode,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';
import {
  expectAddButtonStandard,
  expectNoteButtonStandard,
} from '../../../../../tests/visual/sheet-ui-standard';

/**
 * ─── LANDMARK: SHEET UI STANDARD ──────────────────────────────────────────
 * Живой контракт двух общих стандартов листа: заметка — `NoteButton`
 * (прозрачный фон, `muted`/`primary`, row 24/40 и compact 16/32), «Добавить» —
 * `AddButton` (просмотр — outline, правка — primary). Разметку и классы
 * стережёт `tests/unit/games-ui-standards.test.ts`; здесь проверяется, что
 * тема DH1 отдаёт под эти состояния правильные токены и геометрию.
 *
 * Заметки взяты из фикстуры: заполненные (`Awareness`, `Int`, `Wounds`) и
 * пустые (`Charm`, `Ag`, `Fatigue`) — оба состояния и обе плотности.
 */

/**
 * Add критических состояний виден в обоих режимах, поэтому на нём и
 * проверяются оба тона: в просмотре он outline, после входа в правку —
 * primary. Кнопка не нажимается, правка только читается и отменяется.
 */
async function expectCriticalConditionsAdd(page: Page) {
  const add = page.getByRole('button', {
    name: 'Add critical condition...',
    exact: true,
  });
  await expectAddButtonStandard(
    add,
    'view',
    'Add критических состояний (просмотр)',
  );
  await startEditing(page);
  await expectAddButtonStandard(
    add,
    'edit',
    'Add критических состояний (правка)',
  );
  await leaveEditMode(page, 'save');
}

test.describe(
  'стандарт заметок и «Добавить» dh1',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'desktop: NoteButton row/compact и AddButton view/edit',
      { tag: ['@fast', '@desktop'] },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));
        await expectViewMode(page);

        // Таблица навыков: row-заметки у записанной и пустой строки.
        const skills = page.locator('#skills-talents-panel:visible').first();
        await expectNoteButtonStandard(
          skills.getByRole('button', {
            name: 'Notes for Awareness',
            exact: true,
          }),
          'filled',
          { size: 'row', label: 'Awareness: записанная заметка' },
        );
        await expectNoteButtonStandard(
          skills.getByRole('button', { name: 'Notes for Charm', exact: true }),
          'empty',
          { size: 'row', label: 'Charm: пустая заметка' },
        );
        // MetricBox: та же row-плотность у метрики.
        await expectNoteButtonStandard(
          skills.getByRole('button', { name: 'Notes for Wounds', exact: true }),
          'filled',
          { size: 'row', label: 'Wounds: заметка метрики' },
        );

        // Карточка характеристик: compact 16×16 в сетке ячеек.
        const characteristics = page
          .locator('#characteristics-card:visible')
          .first();
        await expectNoteButtonStandard(
          characteristics.getByRole('button', {
            name: 'Int - Notes',
            exact: true,
          }),
          'filled',
          { size: 'compact', label: 'Int: записанная заметка' },
        );
        await expectNoteButtonStandard(
          characteristics.getByRole('button', {
            name: 'Ag - Notes',
            exact: true,
          }),
          'empty',
          { size: 'compact', label: 'Ag: пустая заметка' },
        );

        await expectCriticalConditionsAdd(page);
      },
    );

    test(
      'mobile: NoteButton row/compact в компактной полосе и AddButton view/edit',
      { tag: ['@fast', '@mobile'] },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));
        await expectViewMode(page);

        const strip = page
          .locator('[data-testid="characteristics-compact"]')
          .first();

        // MetricBox: row на телефоне — зона 40×40.
        await expectNoteButtonStandard(
          strip.getByRole('button', { name: 'Notes for Wounds', exact: true }),
          'filled',
          { size: 'row', label: 'Wounds: заметка метрики (телефон)' },
        );
        await expectNoteButtonStandard(
          strip.getByRole('button', { name: 'Notes for Fatigue', exact: true }),
          'empty',
          { size: 'row', label: 'Fatigue: пустая заметка (телефон)' },
        );

        // Полоса характеристик: compact 16×16 в пятиколоночной сетке.
        await expectNoteButtonStandard(
          strip.getByRole('button', { name: 'Int - Notes', exact: true }),
          'filled',
          { size: 'compact', label: 'Int: записанная заметка (телефон)' },
        );
        await expectNoteButtonStandard(
          strip.getByRole('button', { name: 'Ag - Notes', exact: true }),
          'empty',
          { size: 'compact', label: 'Ag: пустая заметка (телефон)' },
        );

        await expectCriticalConditionsAdd(page);
        await expect(strip).toBeVisible();
      },
    );
  },
);
