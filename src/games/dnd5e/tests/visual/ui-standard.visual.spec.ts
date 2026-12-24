import { expect, test, type Locator } from '@playwright/test';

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
 * Стандарт заметок и Add-кнопок D&D 5e: `NoteButton` (прозрачная иконка,
 * цвет по состоянию заметки) и `AddButton` (светлая в просмотре, акцентная
 * в правке). Проверяем состояния, цвета токенов и плотности на живом листе;
 * тач-цели и размеры квадратов дополнительно стережёт `touch-targets.ts`.
 *
 * Сценарий без эталонов: снимки этих состояний уже входят в `sheets`,
 * `editing` и `dialogs`; здесь — только ассерты через общий хелпер.
 */
test.describe(
  'D&D — стандарт заметок и Add-кнопок',
  { tag: '@plugin:dnd5e' },
  () => {
    test(
      'desktop: заметки и «Добавить» в просмотре и правке',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dnd')));
        await expectViewMode(page);

        // ── Заметки: compact в ячейках характеристик ────────────────────
        const stats = page.locator('#stats-card:visible').first();
        await expectNoteButtonStandard(
          stats.getByRole('button', { name: 'Notes for Wisdom', exact: true }),
          'filled',
          { size: 'compact', label: 'D&D: заметка Wisdom (compact, filled)' },
        );
        await expectNoteButtonStandard(
          stats.getByRole('button', {
            name: 'Notes for Strength',
            exact: true,
          }),
          'empty',
          { size: 'compact', label: 'D&D: заметка Strength (compact, empty)' },
        );

        // ── Заметки: row в карточках (HP, запись, ресурс, настройка, спелл) ─
        const hpNotes = page
          .locator('#hit-points-card:visible')
          .first()
          .getByRole('button', { name: 'Health Notes', exact: true });
        await expect(hpNotes).toHaveAttribute('title', 'Health Notes');
        await expectNoteButtonStandard(hpNotes, 'filled', {
          label: 'D&D: заметка HP (row)',
        });

        const entryNotes = page
          .locator('#attacks-and-spellcasting-box:visible')
          .first()
          .getByRole('button', { name: 'Notes: Intelligence', exact: true });
        await expect(entryNotes).toHaveAttribute('title', 'Notes');
        await expectNoteButtonStandard(entryNotes, 'filled', {
          label: 'D&D: заметка записи заклинаний (row)',
        });

        const resourceNotes = page
          .locator('#combat-resources-card:visible')
          .first()
          .getByRole('button', {
            name: 'Notes for Arcane Recovery',
            exact: true,
          });
        await expectNoteButtonStandard(resourceNotes, 'filled', {
          label: 'D&D: заметка ресурса (row)',
        });

        const attunementNotes = page
          .locator('#attunement-card:visible')
          .first()
          .getByRole('button', {
            name: 'Notes for Cloak of Protection',
            exact: true,
          });
        await expect(attunementNotes).toHaveAttribute('title', 'Notes');
        await expectNoteButtonStandard(attunementNotes, 'filled', {
          label: 'D&D: заметка настройки (row)',
        });

        const spellNotes = page
          .locator('#spells-section:visible')
          .first()
          .getByRole('button', { name: 'Notes for Fireball', exact: true });
        await expectNoteButtonStandard(spellNotes, 'filled', {
          label: 'D&D: заметка заклинания (row)',
        });

        // ── Инвентарь: строка списка, title и label сохранены ─────────────
        // На листе рендерится `equipment` (Spellbook/Component pouch/…);
        // `inventory` из фикстуры — отдельное поле данных и в списке не
        // выводится, поэтому заметки проверяем на реальных строках.
        const inventory = page.locator('#inventory-box:visible').first();
        const spellbookNotes = inventory.getByRole('button', {
          name: 'Notes for Spellbook',
          exact: true,
        });
        const pouchNotes = inventory.getByRole('button', {
          name: 'Notes for Component pouch',
          exact: true,
        });
        await expect(spellbookNotes).toHaveAttribute('title', 'Notes');
        await expect(pouchNotes).toHaveAttribute('title', 'Notes');
        await expectNoteButtonStandard(spellbookNotes, 'empty', {
          label: 'D&D: заметка предмета без текста (row, просмотр)',
        });
        await expectNoteButtonStandard(pouchNotes, 'empty', {
          label: 'D&D: заметка второго предмета (row, просмотр)',
        });

        // ── «Добавить» в просмотре: светлая outline ──────────────────────
        const addView: [string, Locator][] = [
          [
            'Add experience',
            page
              .locator('#progression-section:visible')
              .first()
              .getByRole('button', { name: 'Add experience', exact: true }),
          ],
          [
            'Add Spellcasting Entry',
            page
              .locator('#attacks-and-spellcasting-box:visible')
              .first()
              .getByRole('button', {
                name: 'Add Spellcasting Entry',
                exact: true,
              }),
          ],
          [
            'Add Attack',
            page
              .locator('#attacks-and-spellcasting-box:visible')
              .first()
              .getByRole('button', { name: 'Add Attack', exact: true }),
          ],
          [
            'Add resource',
            page
              .locator('#combat-resources-card:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add Companion',
            page
              .locator('#companions-section:visible')
              .first()
              .getByRole('button', { name: 'Add Companion', exact: true }),
          ],
          [
            'Add boon',
            page
              .locator('#divine-boons-section:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add inventory item',
            inventory.getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add attunement item',
            page
              .locator('#attunement-card:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add spell',
            page
              .locator('#spells-section:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true })
              .first(),
          ],
          [
            'Add trait',
            page
              .locator('#narrative-section:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true })
              .first(),
          ],
          [
            'Add ally',
            page
              .locator('#narrative-treasure-card:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
        ];
        for (const [label, button] of addView) {
          await expectAddButtonStandard(
            button,
            'view',
            `D&D: «${label}» в просмотре`,
          );
        }

        // ── Правка: Add акцентный, заметки остаются row ──────────────────
        await startEditing(page);
        // `AddButton` меняет тон через `transition-colors`; без паузы
        // `readTone` поймал бы промежуточный цвет фона.
        await page.waitForTimeout(250);

        const addEdit: [string, Locator][] = [
          [
            'Add experience',
            page
              .locator('#progression-section:visible')
              .first()
              .getByRole('button', { name: 'Add experience', exact: true }),
          ],
          [
            'Add Spellcasting Entry',
            page
              .locator('#attacks-and-spellcasting-box:visible')
              .first()
              .getByRole('button', {
                name: 'Add Spellcasting Entry',
                exact: true,
              }),
          ],
          [
            'Add Attack',
            page
              .locator('#attacks-and-spellcasting-box:visible')
              .first()
              .getByRole('button', { name: 'Add Attack', exact: true }),
          ],
          [
            'Add resource',
            page
              .locator('#combat-resources-card:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add Companion',
            page
              .locator('#companions-section:visible')
              .first()
              .getByRole('button', { name: 'Add Companion', exact: true }),
          ],
          [
            'Add inventory item',
            page
              .locator('#inventory-box:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true }),
          ],
          [
            'Add spell',
            page
              .locator('#spells-section:visible')
              .first()
              .getByRole('button', { name: 'Add', exact: true })
              .first(),
          ],
        ];
        for (const [label, button] of addEdit) {
          await expectAddButtonStandard(
            button,
            'edit',
            `D&D: «${label}» в правке`,
          );
        }

        // В правке инвентарь рендерит вторую ветку списка: та же row-иконка,
        // title и состояние, но уже рядом с полем имени.
        const editInventory = page.locator('#inventory-box:visible').first();
        const editSpellbookNotes = editInventory.getByRole('button', {
          name: 'Notes for Spellbook',
          exact: true,
        });
        await expect(editSpellbookNotes).toHaveAttribute('title', 'Notes');
        await expectNoteButtonStandard(editSpellbookNotes, 'empty', {
          label: 'D&D: заметка предмета (row, правка)',
        });

        const editResourceNotes = page
          .locator('#combat-resources-card:visible')
          .first()
          .getByRole('button', {
            name: 'Notes for Arcane Recovery',
            exact: true,
          });
        await expectNoteButtonStandard(editResourceNotes, 'filled', {
          label: 'D&D: заметка ресурса (row, правка)',
        });
      },
    );

    test(
      'mobile: заметки и «Добавить» в просмотре',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dnd')));
        await expectViewMode(page);

        // «Add experience» виден в просмотре сразу, в инфо-секции.
        await expectAddButtonStandard(
          page
            .locator('#progression-section:visible')
            .first()
            .getByRole('button', { name: 'Add experience', exact: true }),
          'view',
          'D&D: «Add experience» (mobile, просмотр)',
        );

        await openMobileSection(page, 'Combat Stats', 'combat-section');
        await expectNoteButtonStandard(
          page
            .locator('#hit-points-card:visible')
            .first()
            .getByRole('button', { name: 'Health Notes', exact: true }),
          'filled',
          { label: 'D&D: заметка HP (mobile, row 40)' },
        );
        await expectNoteButtonStandard(
          page
            .locator('#combat-resources-card:visible')
            .first()
            .getByRole('button', {
              name: 'Notes for Arcane Recovery',
              exact: true,
            }),
          'filled',
          { label: 'D&D: заметка ресурса (mobile, row 40)' },
        );
        await expectAddButtonStandard(
          page
            .locator('#attacks-and-spellcasting-box:visible')
            .first()
            .getByRole('button', { name: 'Add Attack', exact: true }),
          'view',
          'D&D: «Add Attack» (mobile, просмотр)',
        );

        await openMobileSection(
          page,
          'Inventory & Attunement',
          'inventory-section',
        );
        const mobileInventory = page.locator('#inventory-box:visible').first();
        const mobileSpellbookNotes = mobileInventory.getByRole('button', {
          name: 'Notes for Spellbook',
          exact: true,
        });
        const mobilePouchNotes = mobileInventory.getByRole('button', {
          name: 'Notes for Component pouch',
          exact: true,
        });
        await expect(mobileSpellbookNotes).toHaveAttribute('title', 'Notes');
        await expect(mobilePouchNotes).toHaveAttribute('title', 'Notes');
        await expectNoteButtonStandard(mobileSpellbookNotes, 'empty', {
          label: 'D&D: заметка предмета без текста (mobile, row 40)',
        });
        await expectNoteButtonStandard(mobilePouchNotes, 'empty', {
          label: 'D&D: заметка второго предмета (mobile, row 40)',
        });
        await expectAddButtonStandard(
          mobileInventory.getByRole('button', { name: 'Add', exact: true }),
          'view',
          'D&D: «Add» инвентаря (mobile, просмотр)',
        );

        await openMobileSection(page, 'Spells', 'spells-section');
        await expectNoteButtonStandard(
          page
            .locator('#spells-section:visible')
            .first()
            .getByRole('button', { name: 'Notes for Fireball', exact: true }),
          'filled',
          { label: 'D&D: заметка заклинания (mobile, row 40)' },
        );
        await expectAddButtonStandard(
          page
            .locator('#spells-section:visible')
            .first()
            .getByRole('button', { name: 'Add', exact: true })
            .first(),
          'view',
          'D&D: «Add» заклинания (mobile, просмотр)',
        );
      },
    );
  },
);
