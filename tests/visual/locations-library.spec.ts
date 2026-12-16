import { expect, test } from '@playwright/test';

import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';

/**
 * Библиотека сцен мастера на временном столе: создание, переименование,
 * ручной порядок и удаление глав и локаций. Демо-стол не мутируется, чтобы
 * параллельные спеки игрока и редактора видели стабильную библиотеку.
 */
test.describe('библиотека сцен: правка', () => {
  test(
    'desktop: создание, переименование, порядок и удаление глав и локаций',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        chapters: ['Prologue', 'Chapter One'],
        locations: [
          {
            chapter: 1,
            name: 'Flooded crypt',
            scenes: [
              { name: 'Hall', grid: { cols: 16, rows: 10 }, x: 0, y: 0 },
              {
                name: 'East chamber',
                grid: { cols: 12, rows: 8 },
                x: 16,
                y: 0,
              },
            ],
          },
          { chapter: 1, name: 'Upper hall', scenes: [] },
        ],
        standalone: [
          { name: 'Bridge', chapter: 1, grid: { cols: 16, rows: 10 } },
          {
            name: 'Camp',
            chapter: 1,
            grid: { cols: 12, rows: 8 },
            background: 'paper',
          },
        ],
      });
      await openScratchScenesTab(page, scratch.partyId);

      // Первая глава пустая: подсказка и плитки создания, без локаций.
      await expect(page.getByTestId('chapter-title')).toHaveText('Prologue');
      await expect(page.getByTestId('scenes-gallery-empty')).toBeVisible();
      await expect(page.getByTestId('location-create-tile')).toBeVisible();

      await page
        .getByTestId('chapter-select')
        .filter({ hasText: 'Chapter One' })
        .click();
      await expect(page.getByTestId('location-card')).toHaveCount(2);
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(2);

      // Ручной порядок локаций: пункт «опустить» в меню карточки.
      await page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .getByTestId('location-menu')
        .click();
      await page.getByTestId('location-move-down').click();
      await expect(page.getByTestId('location-card').nth(0)).toContainText(
        'Upper hall',
      );
      await expect(page.getByTestId('location-card').nth(1)).toContainText(
        'Flooded crypt',
      );

      // Новая глава создаётся в конец и сразу выбирается.
      await page.getByTestId('chapter-create').click();
      const chapterDialog = page.getByRole('dialog');
      await expect(chapterDialog).toContainText('New chapter');
      await chapterDialog.getByLabel('Chapter name').fill('Epilogue');
      await chapterDialog
        .getByRole('button', { name: 'Create chapter' })
        .click();
      await expect(chapterDialog).toHaveCount(0);
      await expect(page.getByTestId('chapter-title')).toHaveText('Epilogue');
      await expect(page.getByTestId('chapter-select')).toHaveCount(3);

      // Переименование и порядок глав — через меню главы.
      await page
        .getByTestId('chapter-item')
        .filter({ hasText: 'Epilogue' })
        .getByTestId('chapter-menu')
        .click();
      await page.getByTestId('chapter-rename').click();
      const renameDialog = page.getByRole('dialog');
      await renameDialog.getByLabel('Chapter name').fill('Afterword');
      await renameDialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByTestId('chapter-title')).toHaveText('Afterword');
      await page
        .getByTestId('chapter-item')
        .filter({ hasText: 'Afterword' })
        .getByTestId('chapter-menu')
        .click();
      await page.getByTestId('chapter-move-up').click();
      await expect(page.getByTestId('chapter-item').nth(0)).toContainText(
        'Prologue',
      );
      await expect(page.getByTestId('chapter-item').nth(1)).toContainText(
        'Afterword',
      );
      await expect(page.getByTestId('chapter-item').nth(2)).toContainText(
        'Chapter One',
      );

      // Непустую главу удалить нельзя: пункт меню заблокирован с подсказкой.
      await page
        .getByTestId('chapter-item')
        .filter({ hasText: 'Chapter One' })
        .getByTestId('chapter-menu')
        .click();
      await expect(page.getByTestId('chapter-delete')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.keyboard.press('Escape');

      // Пустая глава удаляется с подтверждением.
      await page
        .getByTestId('chapter-item')
        .filter({ hasText: 'Afterword' })
        .getByTestId('chapter-menu')
        .click();
      await page.getByTestId('chapter-delete').click();
      const deleteChapter = page.getByTestId('delete-chapter-dialog');
      await expect(deleteChapter).toContainText(
        'Delete the chapter “Afterword”?',
      );
      await deleteChapter.getByRole('button', { name: 'Delete' }).click();
      await expect(deleteChapter).toHaveCount(0);
      await expect(page.getByTestId('chapter-select')).toHaveCount(2);
      await expect(page.getByTestId('chapter-title')).toHaveText('Prologue');

      // Новая локация в выбранной главе: по умолчанию 1 m и тёмный камень.
      await page.getByTestId('location-create-tile').click();
      const locationDialog = page.getByTestId('location-dialog');
      await expect(locationDialog).toContainText('New location in “Prologue”');
      await locationDialog.getByLabel('Location name').fill('Gate');
      await locationDialog.getByTestId('location-dialog-submit').click();
      await expect(locationDialog).toHaveCount(0);
      const gate = page
        .getByTestId('location-card')
        .filter({ hasText: 'Gate' });
      await expect(gate).toHaveCount(1);
      await expect(gate.getByTestId('location-meta')).toContainText(
        'Scenes: 0',
      );
      await expect(gate).toContainText('1 m · Dark stone');

      // Переименование локации через её меню.
      await gate.getByTestId('location-menu').click();
      await page.getByTestId('location-edit').click();
      const editDialog = page.getByTestId('location-dialog');
      await editDialog.getByLabel('Location name').fill('Gatehouse');
      await editDialog.getByTestId('location-dialog-submit').click();
      await expect(editDialog).toHaveCount(0);
      await expect(
        page.getByTestId('location-card').filter({ hasText: 'Gatehouse' }),
      ).toHaveCount(1);

      // Удаление локации со сценами: сцены остаются одиночными в главе.
      await page
        .getByTestId('chapter-select')
        .filter({ hasText: 'Chapter One' })
        .click();
      await page
        .getByTestId('location-card')
        .filter({ hasText: 'Flooded crypt' })
        .getByTestId('location-menu')
        .click();
      await page.getByTestId('location-delete').click();
      const deleteLocation = page.getByTestId('delete-location-dialog');
      await expect(deleteLocation).toContainText('Scenes are kept: 2');
      await deleteLocation.getByRole('button', { name: 'Delete' }).click();
      await expect(deleteLocation).toHaveCount(0);
      await expect(page.getByTestId('location-card')).toHaveCount(1);
      await expect(page.getByTestId('scene-gallery-card')).toHaveCount(4);
      await expect(
        page.getByTestId('scene-gallery-card').filter({ hasText: 'Hall' }),
      ).toHaveCount(1);
      await expect(
        page
          .getByTestId('scene-gallery-card')
          .filter({ hasText: 'East chamber' }),
      ).toHaveCount(1);
      await expectNoRawI18nKeys(page, 'библиотека после правок (en)');
      await expectNoHorizontalOverflow(page);
    },
  );
});
