import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectMapPreviewsReady,
  openLocationOverview,
  openScratchScenesTab,
  seedCryptParty,
  seedScratchParty,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';

/**
 * Обзор локации: показ сцены на ТВ, поля X/Y, перетаскивание и стрелки,
 * добавление/подстройка/перенос сцен, новая сцена с наследованием параметров
 * локации и лимит 20 сцен. Все мутации — на временном столе, демо-стол не
 * трогаем.
 */
test.describe('обзор локации', () => {
  test(
    'desktop: Show на ТВ, X/Y, стрелки и перетаскивание',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context);
      const hallId = scratch.sceneIds.Hall;
      const eastId = scratch.sceneIds['East chamber'];
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);

      const hall = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Hall' })
        .first();
      const east = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'East chamber' });
      const hallTile = page.locator(
        `[data-testid="location-map-tile"][data-scene-id="${hallId}"]`,
      );
      const eastTile = page.locator(
        `[data-testid="location-map-tile"][data-scene-id="${eastId}"]`,
      );

      // Первая созданная сцена (Hall) уже активна; Show у East переключает ТВ.
      await expect(hall.getByTestId('location-row-on-tv')).toBeVisible();
      await expect(hallTile).toHaveAttribute('data-active', 'true');
      await east.getByTestId('location-show').click();
      await expect(east.getByTestId('location-row-on-tv')).toBeVisible();
      await expect(eastTile).toHaveAttribute('data-active', 'true');
      await expect(hallTile).not.toHaveAttribute('data-active', 'true');
      await expect(hall.getByTestId('location-row-on-tv')).toHaveCount(0);
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'On TV: East chamber',
      );

      // Активная сцена подсвечена и в библиотеке: карточка локации и карточка
      // одиночной сцены отражают одно и то же состояние ТВ.
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect(page.getByTestId('location-on-tv')).toContainText(
        'East chamber',
      );
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);

      // Режим расстановки: подсказка, поля X/Y и клавиатура на плитке.
      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-layout-hint')).toBeVisible();
      await expect(east.getByTestId('location-scene-x')).toHaveValue('16');
      await expect(east.getByTestId('location-scene-y')).toHaveValue('0');
      await eastTile.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('layout-error')).toContainText(
        'Cell 15,0 is occupied by “Hall”',
      );
      await expect(east.getByTestId('location-scene-x')).toHaveValue('16');
      await page.keyboard.press('ArrowRight');
      await expect(east.getByTestId('location-scene-x')).toHaveValue('17');
      await expect(page.getByTestId('layout-error')).toHaveCount(0);
      await page.keyboard.press('ArrowDown');
      await expect(east.getByTestId('location-scene-y')).toHaveValue('1');

      // Поля X/Y: невалидное число и пересечение отклоняются, значения
      // возвращаются к фактической позиции; свободная клетка сохраняется.
      const xInput = east.getByTestId('location-scene-x');
      const yInput = east.getByTestId('location-scene-y');
      await xInput.fill('0');
      await xInput.press('Enter');
      await expect(page.getByTestId('layout-error')).toContainText(
        'Cell 0,1 is occupied by “Hall”',
      );
      await expect(xInput).toHaveValue('17');
      await yInput.fill('-1');
      await yInput.press('Enter');
      await expect(page.getByTestId('layout-error')).toContainText(
        'Enter a whole number of cells',
      );
      await expect(yInput).toHaveValue('1');
      await xInput.fill('16');
      await xInput.press('Enter');
      await expect(xInput).toHaveValue('16');
      await yInput.fill('12');
      await yInput.press('Enter');
      await expect(yInput).toHaveValue('12');
      await expect(page.getByTestId('layout-error')).toHaveCount(0);

      // Перетаскивание с привязкой к клетке: сдвиг на одну клетку вниз.
      const mapBox = await page.getByTestId('location-map').boundingBox();
      const tileBox = await eastTile.boundingBox();
      expect(mapBox).not.toBeNull();
      expect(tileBox).not.toBeNull();
      const cellHeight = mapBox!.height / 22;
      const startX = tileBox!.x + tileBox!.width / 2;
      const startY = tileBox!.y + tileBox!.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX, startY + cellHeight, { steps: 6 });
      await page.mouse.up();
      await expect(east.getByTestId('location-scene-y')).toHaveValue('13');
      await expect(
        page
          .getByTestId('location-scene-row')
          .locator('[data-preview-state="ready"]'),
      ).toHaveCount(2);
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'расстановка: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'locations-overview-layout-desktop-en.png');

      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-layout-hint')).toHaveCount(0);
      await expect(east.getByTestId('location-scene-position')).toHaveText(
        'x 16 · y 13',
      );
    },
  );

  test(
    'desktop: добавление, подстройка, перенос и новая сцена в локации',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context, {
        withUpperHall: true,
        withCamp: true,
      });
      const bridgeId = scratch.sceneIds.Bridge;
      const campId = scratch.sceneIds.Camp;
      const hallId = scratch.sceneIds.Hall;
      const upperId = scratch.locationIds[1];
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);
      const row = (id: string) =>
        page.locator(
          `[data-testid="location-scene-row"][data-scene-id="${id}"]`,
        );

      // Одиночная сцена той же главы добавляется в свободную клетку.
      await page.getByTestId('location-add-scene').click();
      const addDialog = page.getByTestId('add-scene-dialog');
      const bridgeRow = addDialog.locator(
        `[data-testid="add-scene-row"][data-scene-id="${bridgeId}"]`,
      );
      const campRow = addDialog.locator(
        `[data-testid="add-scene-row"][data-scene-id="${campId}"]`,
      );
      await bridgeRow.getByTestId('add-scene-add').click();
      await expect(addDialog).toHaveCount(0);
      await expect(row(bridgeId)).toContainText('x 28 · y 0');

      // Конфликт фона: добавление заблокировано, но есть явная подстройка.
      await page.getByTestId('location-add-scene').click();
      await expect(campRow).toContainText('Background differs');
      await expect(campRow.getByTestId('add-scene-add')).toHaveCount(0);
      await campRow.getByTestId('add-scene-match').click();
      await expect(addDialog).toHaveCount(0);
      await expect(row(campId)).toContainText('x 44 · y 0');
      const listResponse = await page.request.get(
        `/api/parties/${scratch.partyId}/scenes`,
      );
      const listBody = (await listResponse.json()) as {
        scenes: Array<{
          id: string;
          background: string;
          locationId?: string;
          grid: { unit: string; size: number };
        }>;
      };
      const matchedCamp = listBody.scenes.find((item) => item.id === campId);
      expect(matchedCamp?.background).toBe('stone-dark');
      expect(matchedCamp?.locationId).toBe(scratch.locationIds[0]);
      expect(matchedCamp?.grid).toMatchObject({ unit: 'ft', size: 5 });

      // Перенос между локациями: предупреждение о сбросе позиции в 0,0.
      await row(bridgeId).getByTestId('location-scene-menu').click();
      await page.getByTestId('location-scene-move').click();
      const placeDialog = page.getByTestId('place-scene-dialog');
      await expect(placeDialog).toContainText('Move scene “Bridge”');
      const upperRow = placeDialog.locator(
        `[data-testid="place-scene-location-row"][data-location-id="${upperId}"]`,
      );
      await upperRow.getByTestId('place-scene-location').click();
      await expect(placeDialog).toContainText(
        'Its position resets to 0,0 in the new location.',
      );
      await placeDialog.getByTestId('place-scene-confirm').click();
      await expect(placeDialog).toHaveCount(0);
      await expect(row(bridgeId)).toHaveCount(0);
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect(
        page.getByTestId('location-card').filter({ hasText: 'Upper hall' }),
      ).toContainText('Scenes: 1');
      await openLocationOverview(page, 'Upper hall');
      await expect(row(bridgeId)).toContainText('x 0 · y 0');

      // Встречный перенос в занятую клетку 0,0 блокируется с именем сцены.
      await page.getByTestId('location-add-scene').click();
      const fromHall = addDialog.locator(
        `[data-testid="add-scene-row"][data-scene-id="${hallId}"]`,
      );
      await expect(fromHall).toContainText('occupied by “Bridge”');
      await expect(fromHall.getByTestId('add-scene-move')).toBeDisabled();
      await addDialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(addDialog).toHaveCount(0);

      // Новая сцена наследует сетку и фон локации, встаёт в свободную клетку
      // и открывает редактор; «Готово» возвращает в обзор локации.
      await page.getByTestId('location-new-scene').click();
      const createDialog = page.getByRole('dialog');
      await expect(createDialog).toContainText(
        'inherits its grid and background',
      );
      await createDialog.getByLabel('Scene name').fill('Storeroom');
      await createDialog.getByRole('button', { name: 'Create' }).click();
      const overlay = page.getByTestId('scene-editor-overlay');
      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText('Storeroom');
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await page.getByTestId('scene-editor-done').click();
      await expect(overlay).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      const storeroomRow = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Storeroom' });
      await expect(storeroomRow).toContainText('x 16 · y 0');
      const afterCreate = (await (
        await page.request.get(`/api/parties/${scratch.partyId}/scenes`)
      ).json()) as {
        scenes: Array<{
          name: string;
          background: string;
          locationId?: string;
          grid: { cols: number; rows: number; unit: string; size: number };
        }>;
      };
      const storeroom = afterCreate.scenes.find(
        (item) => item.name === 'Storeroom',
      );
      expect(storeroom?.locationId).toBe(upperId);
      expect(storeroom?.background).toBe('stone-dark');
      expect(storeroom?.grid).toEqual({
        cols: 24,
        rows: 16,
        unit: 'ft',
        size: 5,
      });

      // У сцены в локации сетка и фон принадлежат локации: поля заблокированы,
      // размеры сцены (cols/rows) остаются доступны.
      await row(bridgeId).getByTestId('location-scene-edit').click();
      await expect(overlay).toBeVisible();
      await overlay.getByRole('tab', { name: 'Scene' }).click();
      await expect(page.getByTestId('scene-location-grid-hint')).toContainText(
        'The grid and background belong to the location “Upper hall”',
      );
      await expect(
        overlay.getByRole('combobox', { name: 'Unit' }),
      ).toBeDisabled();
      await expect(
        overlay.getByRole('combobox', { name: 'Background' }),
      ).toBeDisabled();
      await expect(page.locator('#scene-cell')).toBeDisabled();
      await expect(page.locator('#scene-cols')).toBeEnabled();
      await expectNoRawI18nKeys(page, 'обзор и редактор (en)');
      await expectNoHorizontalOverflow(page);
      await page.getByTestId('scene-editor-done').click();
      await expect(overlay).toHaveCount(0);
      await expect(page.getByTestId('location-overview')).toBeVisible();
    },
  );

  test(
    'desktop: лимит 20 сцен в локации',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        chapters: ['Chapter One'],
        locations: [
          {
            chapter: 0,
            name: 'Packed hall',
            scenes: Array.from({ length: 20 }, (_, index) => ({
              name: `Chamber ${index + 1}`,
              grid: { cols: 16, rows: 10, unit: 'ft' as const, size: 5 },
              x: (index % 4) * 16,
              y: Math.floor(index / 4) * 10,
            })),
          },
        ],
      });
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Packed hall');
      await expect(page.getByTestId('location-scene-row')).toHaveCount(20);
      await expect(page.getByTestId('location-map-tile')).toHaveCount(20);
      await expect(page.getByTestId('location-limit')).toContainText(
        'A location holds at most 20 scenes.',
      );
      await expect(page.getByTestId('location-add-scene')).toBeDisabled();
      await expect(page.getByTestId('location-new-scene')).toBeDisabled();
      await expectNoHorizontalOverflow(page);
    },
  );
});
