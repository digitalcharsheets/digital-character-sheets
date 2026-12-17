import { expect, test } from '@playwright/test';

import { openScratchScenesTab, seedScratchParty } from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';

/**
 * Библиотека сцен мастера на временном столе: создание, переименование,
 * ручной порядок и удаление глав и локаций; пресеты холста 48×32 / 72×48,
 * нестандартный холст как есть и запрет уменьшения под размещённые сцены;
 * пресеты размера сцены при создании. Демо-стол не мутируется, чтобы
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

      // Новая локация в выбранной главе: по умолчанию холст 48×32, 1 m и
      // тёмный камень; пресет 48×32 уже выбран.
      await page.getByTestId('location-create-tile').click();
      const locationDialog = page.getByTestId('location-dialog');
      await expect(locationDialog).toContainText('New location in “Prologue”');
      await expect(page.getByTestId('location-canvas-48x32')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(
        page.getByTestId('location-canvas-72x48'),
      ).not.toHaveAttribute('aria-pressed', 'true');
      await locationDialog.getByLabel('Location name').fill('Gate');
      await locationDialog.getByTestId('location-dialog-submit').click();
      await expect(locationDialog).toHaveCount(0);
      const gate = page
        .getByTestId('location-card')
        .filter({ hasText: 'Gate' });
      await expect(gate).toHaveCount(1);
      await expect(gate.getByTestId('location-meta')).toContainText(
        'Scenes: 0 · 48×32 cells',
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

  test(
    'desktop: пресеты холста и сцен, нестандартный холст и запрет уменьшения',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        chapters: ['Chapter One'],
        locations: [
          { chapter: 0, name: 'Preset hall' },
          { chapter: 0, name: 'Custom hall', cols: 60, rows: 40 },
          {
            chapter: 0,
            name: 'Wide hall',
            cols: 72,
            rows: 48,
            scenes: [
              { name: 'Wing', grid: { cols: 12, rows: 8 }, x: 60, y: 0 },
            ],
          },
        ],
      });
      await openScratchScenesTab(page, scratch.partyId);
      const listJson = async () =>
        (await (
          await page.request.get(`/api/parties/${scratch.partyId}/scenes`)
        ).json()) as {
          scenes: Array<{
            id: string;
            name: string;
            chapterId?: string;
            locationId?: string;
            grid: { cols: number; rows: number; unit: string; size: number };
            background: string;
          }>;
          locations: Array<{
            id: string;
            name: string;
            cols: number;
            rows: number;
          }>;
        };
      const card = (name: string) =>
        page.getByTestId('location-card').filter({ hasText: name });

      // Нестандартный холст показывается как есть, пресеты — своими размерами.
      await expect(
        card('Preset hall').getByTestId('location-meta'),
      ).toContainText('48×32');
      await expect(
        card('Custom hall').getByTestId('location-meta'),
      ).toContainText('60×40');
      await expect(
        card('Wide hall').getByTestId('location-meta'),
      ).toContainText('72×48');

      // Создание локации с пресетом 72×48: размер уходит в API.
      await page.getByTestId('location-create-tile').click();
      const createDialog = page.getByTestId('location-dialog');
      await page.getByTestId('location-canvas-72x48').click();
      await expect(page.getByTestId('location-canvas-72x48')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await createDialog.getByLabel('Location name').fill('New hall');
      await createDialog.getByTestId('location-dialog-submit').click();
      await expect(createDialog).toHaveCount(0);
      await expect(card('New hall').getByTestId('location-meta')).toContainText(
        '72×48',
      );
      const created = (await listJson()).locations.find(
        (item) => item.name === 'New hall',
      );
      expect(created).toMatchObject({ cols: 72, rows: 48 });

      // Нестандартный холст: в диалоге отдельная плитка «Custom», пресеты не
      // выбраны; переименование не меняет размеры.
      await card('Custom hall').getByTestId('location-menu').click();
      await page.getByTestId('location-edit').click();
      const customDialog = page.getByTestId('location-dialog');
      await expect(page.getByTestId('location-canvas-custom')).toContainText(
        'Custom (60×40)',
      );
      await expect(
        page.getByTestId('location-canvas-48x32'),
      ).not.toHaveAttribute('aria-pressed', 'true');
      await customDialog.getByLabel('Location name').fill('Custom keep');
      await customDialog.getByTestId('location-dialog-submit').click();
      await expect(customDialog).toHaveCount(0);
      await expect(
        card('Custom keep').getByTestId('location-meta'),
      ).toContainText('60×40');

      // Уменьшение холста под размещённую сцену Wing (60…72) блокируется:
      // предупреждение с именем сцены, сохранение недоступно; выбор 72×48
      // снимает блокировку.
      await card('Wide hall').getByTestId('location-menu').click();
      await page.getByTestId('location-edit').click();
      const wideDialog = page.getByTestId('location-dialog');
      await page.getByTestId('location-canvas-48x32').click();
      const overflow = page.getByTestId('location-canvas-overflow');
      await expect(overflow).toContainText('48×32');
      await expect(overflow).toContainText('Wing');
      await expect(
        wideDialog.getByTestId('location-dialog-submit'),
      ).toBeDisabled();
      await page.getByTestId('location-canvas-72x48').click();
      await expect(overflow).toHaveCount(0);
      // Возврат к исходному холсту снова делает форму «чистой»: кнопка
      // сохранения оживает только после реального изменения (имя).
      await wideDialog.getByLabel('Location name').fill('Wide keep');
      await expect(
        wideDialog.getByTestId('location-dialog-submit'),
      ).toBeEnabled();
      await wideDialog.getByTestId('location-dialog-submit').click();
      await expect(wideDialog).toHaveCount(0);
      const wide = (await listJson()).locations.find(
        (item) => item.name === 'Wide keep',
      );
      expect(wide).toMatchObject({ cols: 72, rows: 48 });

      // Одиночная сцена: пресет 24×24, дефолтные unit/size/background главы.
      await page.getByTestId('scene-create-tile').click();
      const sceneDialog = page.getByTestId('scene-create-dialog');
      await expect(page.getByTestId('scene-grid-preset-24x16')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('scene-grid-preset-24x24').click();
      await sceneDialog.getByLabel('Scene name').fill('Watch post');
      await page.getByTestId('scene-create-submit').click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await page.getByTestId('scene-editor-done').click();
      await expect(overlay).toHaveCount(0);
      const watchCard = page
        .getByTestId('scene-gallery-card')
        .filter({ hasText: 'Watch post' });
      await expect(watchCard).toHaveCount(1);
      await expect(watchCard).toContainText('24×24');
      const body = await listJson();
      const watch = body.scenes.find((item) => item.name === 'Watch post');
      expect(watch).toMatchObject({
        chapterId: scratch.chapterIds[0],
        background: 'stone-dark',
        grid: { cols: 24, rows: 24, unit: 'm', size: 1 },
      });
      expect(watch?.locationId).toBeUndefined();

      await expectNoRawI18nKeys(page, 'пресеты (en)');
      await expectNoHorizontalOverflow(page);
    },
  );
});
