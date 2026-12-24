import { expect, test } from '@playwright/test';

import {
  expectViewMode,
  gameCharacterId,
  openApp,
  openMobileSection,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';
import {
  expectAddButtonStandard,
  expectNoteButtonStandard,
} from '../../../../../tests/visual/sheet-ui-standard';

/**
 * ─── LANDMARK: DH2 NOTES AND ADD STANDARD ─────────────────────────────────
 * Живые проверки единых примитивов листа: заметка — `NoteButton` (без фона,
 * пусто — `muted-foreground`, записано — `primary`; row 24/40, compact
 * 16/32), «Добавить» — `AddButton` (просмотр — outline, правка — primary).
 * Цвета и геометрию меряет общий хелпер; эталоны сценарий не снимает.
 */
test.describe(
  'лист Dark Heresy 2e — стандарт заметок и Add',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'desktop: заметки и Add по стандарту (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));
        await expectViewMode(page);

        // Row-заметки: пустая — muted, записанная — primary; фон прозрачный.
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Wounds', exact: true }),
          'empty',
          { size: 'row', label: 'Wounds: заметка (row, empty)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', {
            name: 'Notes for Insanity',
            exact: true,
          }),
          'filled',
          { size: 'row', label: 'Insanity: заметка (row, filled)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Inquiry', exact: true }),
          'filled',
          { size: 'row', label: 'Inquiry: заметка (row, filled)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Iron Jaw', exact: true }),
          'filled',
          { size: 'row', label: 'Iron Jaw: заметка (row, filled)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', {
            name: 'Notes for Grenades',
            exact: true,
          }),
          'filled',
          { size: 'row', label: 'Grenades: заметка (row, filled)' },
        );

        // Ячейки характеристик: компактный квадрат 16×16, включая Влияние.
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'WS - Notes', exact: true }),
          'empty',
          { size: 'compact', label: 'WS: заметка (compact, empty)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Ifl - Notes', exact: true }),
          'empty',
          { size: 'compact', label: 'Ifl: заметка (compact, empty)' },
        );

        // Add в просмотре: таланты, критические состояния, оружие, ресурсы и
        // XP-диалог — светлые; в правке те же кнопки становятся акцентными.
        const talentsAdd = page
          .locator('#talents-section:visible')
          .getByRole('button', { name: 'Add', exact: true });
        await expectAddButtonStandard(talentsAdd, 'view', 'Add таланта (view)');

        // В панели навыков три Add-блока; последний — критические состояния.
        const criticalAdd = page
          .locator('#skills-talents-panel:visible')
          .getByRole('button', { name: 'Add', exact: true })
          .last();
        await expectAddButtonStandard(
          criticalAdd,
          'view',
          'Add критического состояния (view)',
        );

        const meleeAdd = page.getByTestId('add-melee-weapon');
        await expectAddButtonStandard(meleeAdd, 'view', 'Add оружия (view)');

        const resourceAdd = page
          .getByTestId('custom-resources')
          .getByRole('button', { name: 'Add resource', exact: true });
        await expectAddButtonStandard(
          resourceAdd,
          'view',
          'Add ресурса (view)',
        );

        const addXp = page.getByRole('button', {
          name: 'Add XP',
          exact: true,
        });
        await expectAddButtonStandard(addXp, 'view', 'Add XP (view)');

        await addXp.click();
        const awardDialog = page.getByRole('dialog');
        await expect(awardDialog).toBeVisible();
        await expectAddButtonStandard(
          awardDialog.getByRole('button', { name: 'Add', exact: true }),
          'edit',
          'Add в диалоге начисления XP',
        );
        await page.keyboard.press('Escape');
        await expect(awardDialog).toHaveCount(0);

        await startEditing(page);
        await expectAddButtonStandard(talentsAdd, 'edit', 'Add таланта (edit)');
        await expectAddButtonStandard(
          criticalAdd,
          'edit',
          'Add критического состояния (edit)',
        );
        await expectAddButtonStandard(meleeAdd, 'edit', 'Add оружия (edit)');
        await expectAddButtonStandard(
          resourceAdd,
          'edit',
          'Add ресурса (edit)',
        );
        await expectAddButtonStandard(addXp, 'edit', 'Add XP (edit)');

        // Заметка остаётся прозрачной и акцентной и в правке.
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Iron Jaw', exact: true }),
          'filled',
          { size: 'row', label: 'Iron Jaw: заметка в правке' },
        );
      },
    );

    test(
      'mobile: заметки и Add по стандарту (en)',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));
        await expectViewMode(page);

        // Компактная полоса: заметки характеристик 16×16. У Влияния
        // `touch={false}`: иначе зона 32 px перекрыла бы «+».
        const wsNote = page.getByRole('button', {
          name: 'WS - Notes',
          exact: true,
        });
        await expectNoteButtonStandard(wsNote, 'empty', {
          size: 'compact',
          label: 'WS: заметка (compact)',
        });
        const influenceNote = page.getByRole('button', {
          name: 'Ifl - Notes',
          exact: true,
        });
        await expectNoteButtonStandard(influenceNote, 'empty', {
          size: 'compact',
          label: 'Ifl: заметка (compact)',
        });
        const influenceBox = await influenceNote.boundingBox();
        expect(influenceBox, 'заметка Влияния: геометрия').not.toBeNull();
        const hitLeftOfInfluence = await page.evaluate(
          ({ x, y }) => {
            const element = document.elementFromPoint(x, y);
            return element?.closest('[data-note-button]') !== null;
          },
          { x: influenceBox!.x - 8, y: influenceBox!.y + 8 },
        );
        expect(
          hitLeftOfInfluence,
          'Влияние: compact-заметка не расширяет зону нажатия',
        ).toBe(false);

        // Row-заметки метрик: пустая и записанная.
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Wounds', exact: true }),
          'empty',
          { size: 'row', label: 'Wounds: заметка (row, empty)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', {
            name: 'Notes for Insanity',
            exact: true,
          }),
          'filled',
          { size: 'row', label: 'Insanity: заметка (row, filled)' },
        );

        // Критические состояния в компактной полосе: Add светлый в просмотре.
        const criticalAdd = page
          .getByTestId('characteristics-compact')
          .getByRole('button', { name: 'Add', exact: true });
        await expectAddButtonStandard(
          criticalAdd,
          'view',
          'Add критического состояния (view)',
        );

        // Навыки: row-заметки в таблице (пустая и записанная) и Add.
        await openMobileSection(page, 'Skills', 'skills-section');
        await expectNoteButtonStandard(
          page.getByRole('button', {
            name: 'Notes for Awareness',
            exact: true,
          }),
          'empty',
          { size: 'row', label: 'Awareness: заметка (row, empty)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Inquiry', exact: true }),
          'filled',
          { size: 'row', label: 'Inquiry: заметка (row, filled)' },
        );
        const skillsAdd = page
          .locator('#skills-section:visible')
          .getByRole('button', { name: 'Add', exact: true });
        await expectAddButtonStandard(skillsAdd, 'view', 'Add навыка (view)');

        // Таланты: заметки и Add в просмотре.
        await openMobileSection(page, 'Talents & Traits', 'talents-section');
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Iron Jaw', exact: true }),
          'filled',
          { size: 'row', label: 'Iron Jaw: заметка (row, filled)' },
        );
        await expectNoteButtonStandard(
          page.getByRole('button', {
            name: 'Notes for Total Recall',
            exact: true,
          }),
          'empty',
          { size: 'row', label: 'Total Recall: заметка (row, empty)' },
        );
        const talentsAdd = page
          .locator('#talents-section:visible')
          .getByRole('button', { name: 'Add', exact: true });
        await expectAddButtonStandard(talentsAdd, 'view', 'Add таланта (view)');

        // Ресурсы в инвентаре: компактные ячейки заметок и Add ресурса.
        await openMobileSection(page, 'Inventory', 'inventory-section');
        const resources = page.getByTestId('custom-resources');
        await expectNoteButtonStandard(
          resources.getByRole('button', {
            name: 'Notes for Grenades',
            exact: true,
          }),
          'filled',
          { size: 'compact', label: 'Grenades: заметка (compact, filled)' },
        );
        await expectNoteButtonStandard(
          resources.getByRole('button', {
            name: 'Notes for Stimm',
            exact: true,
          }),
          'empty',
          { size: 'compact', label: 'Stimm: заметка (compact, empty)' },
        );
        const resourceAdd = resources.getByRole('button', {
          name: 'Add resource',
          exact: true,
        });
        await expectAddButtonStandard(
          resourceAdd,
          'view',
          'Add ресурса (view)',
        );

        // В правке Add становится акцентным; заметки остаются прозрачными.
        await startEditing(page);
        await expectAddButtonStandard(
          criticalAdd,
          'edit',
          'Add критического состояния (edit)',
        );
        await expectAddButtonStandard(
          resourceAdd,
          'edit',
          'Add ресурса (edit)',
        );

        await openMobileSection(page, 'Talents & Traits', 'talents-section');
        await expectAddButtonStandard(talentsAdd, 'edit', 'Add таланта (edit)');
        await expectNoteButtonStandard(
          page.getByRole('button', { name: 'Notes for Iron Jaw', exact: true }),
          'filled',
          { size: 'row', label: 'Iron Jaw: заметка в правке' },
        );
      },
    );
  },
);
