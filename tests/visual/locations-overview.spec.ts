import { expect, test, type Locator } from '@playwright/test';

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
 * Обзор локации: выбор сцены кликом по плитке, «Показать» на ТВ, фиксированный
 * холст 48×32, X/Y, перетаскивание с магнитом/направляющими и запретом
 * наложения, авто-раскладка, добавление/подстройка/перенос сцен, пресеты
 * создания и переходы. Все мутации — на временном столе, демо-стол не трогаем.
 */
test.describe('обзор локации', () => {
  test(
    'desktop: выбор, Show на ТВ, X/Y, магнит, зум и авто-раскладка',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context);
      const hallId = scratch.sceneIds.Hall;
      const eastId = scratch.sceneIds['East chamber'];
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);

      const map = page.getByTestId('location-map');
      await expect(map).toHaveAttribute('data-cols', '48');
      await expect(map).toHaveAttribute('data-rows', '32');
      const row = (id: string) =>
        page.locator(
          `[data-testid="location-scene-row"][data-scene-id="${id}"]`,
        );
      const tile = (id: string) =>
        page.locator(
          `[data-testid="location-map-tile"][data-scene-id="${id}"]`,
        );
      const hall = row(hallId);
      const east = row(eastId);
      const hallTile = tile(hallId);
      const eastTile = tile(eastId);
      // Плитка и перетаскивание берут начало из фактической позиции
      // раскладки, а поля X/Y показывают черновик: после Enter он может
      // опережать оптимистичный коммит, который встаёт в очередь за
      // предыдущим PATCH. Поэтому перед drag сверяемся с aria-label плитки.
      const expectEastAt = async (x: number, y: number) => {
        await expect(eastTile).toHaveAttribute(
          'aria-label',
          new RegExp(`at ${x},${y}(, live)?$`),
        );
      };

      // Первая созданная сцена (Hall) уже активна; клик по East только
      // выбирает сцену и НЕ включает эфир.
      await expect(hall).toHaveAttribute('aria-current', 'true');
      await expect(hallTile).toHaveAttribute('data-active', 'true');
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Hall',
      );
      await eastTile.click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'East chamber',
      );
      await expect(eastTile).toHaveAttribute('data-selected', 'true');
      await expect(east).toHaveAttribute('data-selected', 'true');
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Hall',
      );
      await expect(page.getByTestId('overview-on-tv')).toHaveCount(1);
      await expect(hall).toHaveAttribute('aria-current', 'true');
      await expect(east).not.toHaveAttribute('aria-current', 'true');
      await expect(eastTile).not.toHaveAttribute('data-active', 'true');

      // Явная кнопка «Показать» в панели выбранной сцены переключает эфир.
      await page.getByTestId('location-selected-show').click();
      await expect(east).toHaveAttribute('aria-current', 'true');
      await expect(eastTile).toHaveAttribute('data-active', 'true');
      await expect(hallTile).not.toHaveAttribute('data-active', 'true');
      await expect(hall).not.toHaveAttribute('aria-current', 'true');
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: East chamber',
      );
      // У активной сцены кнопки «Показать» в панели и строке нет.
      await expect(page.getByTestId('location-selected-show')).toHaveCount(0);
      await expect(page.getByTestId('location-selected-scene')).toHaveAttribute(
        'data-active',
        'true',
      );
      await expect(east.getByTestId('location-show')).toHaveCount(0);
      await expect(hall.getByTestId('location-show')).toBeVisible();

      // Клик по Hall меняет только выбор; кнопка «Показать» в строке — явная.
      await hallTile.click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'Hall',
      );
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: East chamber',
      );
      await expect(
        page.getByTestId('location-selected-scene'),
      ).not.toHaveAttribute('data-active', 'true');
      await hall.getByTestId('location-show').click();
      await expect(page.getByTestId('overview-on-tv')).toContainText(
        'Live: Hall',
      );
      await expect(hallTile).toHaveAttribute('data-active', 'true');
      await expect(page.getByTestId('location-selected-show')).toHaveCount(0);
      await expect(page.getByTestId('location-selected-scene')).toHaveAttribute(
        'data-active',
        'true',
      );

      // Активная сцена отражена в библиотеке одним индикатором у счётчика.
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await expect(page.getByTestId('library-on-tv')).toContainText(
        'Live: Hall',
      );
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);

      // Одна primary на полосу действий: в обычном режиме главная — «Done»,
      // в расстановке — «Finish layout»; вторая кнопка остаётся outline.
      await expect(page.getByTestId('location-done')).toHaveClass(/bg-primary/);
      await expect(page.getByTestId('location-edit-layout')).not.toHaveClass(
        /bg-primary/,
      );

      // Режим расстановки: подсказка, поля X/Y и клавиатура на плитке.
      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-edit-layout')).toHaveClass(
        /bg-primary/,
      );
      await expect(page.getByTestId('location-done')).not.toHaveClass(
        /bg-primary/,
      );
      await expect(page.getByTestId('location-done')).toHaveClass(
        /bg-background/,
      );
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

      // Поля X/Y: невалидное число, пересечение и выход за холст отклоняются,
      // значения возвращаются к фактической позиции; свободная клетка — нет.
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
      // 12×8 при y=30 не влезает в холст 48×32: ошибка с размерами холста.
      await yInput.fill('30');
      await yInput.press('Enter');
      await expect(page.getByTestId('layout-error')).toContainText(
        'Scene “East chamber” does not fit the 48×32 canvas',
      );
      await expect(yInput).toHaveValue('1');
      await xInput.fill('16');
      await xInput.press('Enter');
      // X применяется отдельным PATCH-ем: ждём, пока плитка реально встанет
      // в 16,1, и только потом вводим Y — иначе черновик Y успеет сброситься
      // эффектом от ещё не применённой позиции.
      await expectEastAt(16, 1);
      await yInput.fill('12');
      await yInput.press('Enter');
      // Y встаёт в очередь за PATCH-ем X; без ожидания плитки drag под
      // нагрузкой начнётся со старой клетки 16,1 и уведёт сцену в 22,6.
      await expectEastAt(16, 12);
      await expect(xInput).toHaveValue('16');
      await expect(yInput).toHaveValue('12');
      await expect(page.getByTestId('layout-error')).toHaveCount(0);

      // Перетаскивание с привязкой к клетке: сдвиг на 6 вправо и 5 вниз.
      const mapBox = await map.boundingBox();
      expect(mapBox).not.toBeNull();
      const cellW = mapBox!.width / 48;
      const cellH = mapBox!.height / 32;
      const dragTile = async (deltaCellsX: number, deltaCellsY: number) => {
        const box = await eastTile.boundingBox();
        expect(box).not.toBeNull();
        const startX = box!.x + box!.width / 2;
        const startY = box!.y + box!.height / 2;
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(
          startX + deltaCellsX * cellW,
          startY + deltaCellsY * cellH,
          { steps: 12 },
        );
      };
      await dragTile(6, 5);
      await page.mouse.up();
      await expect(xInput).toHaveValue('22');
      await expect(yInput).toHaveValue('17');
      await expectEastAt(22, 17);

      // Магнит к стыку с Hall: сырая позиция 16.4,5.2 притягивается к 16,5;
      // направляющая показывает стык x=16, сосед подсвечен как стыкующийся.
      await dragTile(16.4 - 22, 5.2 - 17);
      await expect(page.getByTestId('location-map-guide-x')).toHaveAttribute(
        'data-cell',
        '16',
      );
      await expect(hallTile).toHaveAttribute('data-snap-target', 'true');
      await expect(eastTile).toHaveAttribute('data-dragging', 'true');
      await expect(eastTile).not.toHaveAttribute('data-collision', 'true');
      await page.mouse.up();
      await expect(xInput).toHaveValue('16');
      await expect(yInput).toHaveValue('5');
      await expectEastAt(16, 5);

      // Наложение: красный призрак и «Наложение» видны, drop не коммитится,
      // позиция остаётся прежней, а ошибка называет мешающую сцену.
      await dragTile(0.4 - 16, 0.4 - 5);
      await expect(eastTile).toHaveAttribute('data-collision', 'true');
      await expect(page.getByTestId('location-map-collision')).toBeVisible();
      await page.mouse.up();
      await expect(page.getByTestId('layout-error')).toContainText(
        'Cell 0,0 is occupied by “Hall”',
      );
      await expect(xInput).toHaveValue('16');
      await expect(yInput).toHaveValue('5');

      // Авто-раскладка: «В колонку» ставит East под Hall, «В ряд» — справа.
      await page.getByTestId('location-auto-column').click();
      await expect(xInput).toHaveValue('0');
      await expect(yInput).toHaveValue('10');
      await expect(page.getByTestId('layout-error')).toHaveCount(0);
      await page.getByTestId('location-auto-row').click();
      await expect(xInput).toHaveValue('16');
      await expect(yInput).toHaveValue('0');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'расстановка: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'locations-overview-layout-desktop-en.png');

      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-layout-hint')).toHaveCount(0);
      await expect(east.getByTestId('location-scene-position')).toHaveText(
        'x 16 · y 0',
      );

      // Зум и панорама фона: плитка сдвигается, «вписать» возвращает 100%.
      await page.getByTestId('location-map-zoom-in').click();
      await expect(map).toHaveAttribute('data-zoom', '1.25');
      const beforePan = await hallTile.boundingBox();
      const mapAfterZoom = await map.boundingBox();
      const bgX = mapAfterZoom!.x + mapAfterZoom!.width * 0.55;
      const bgY = mapAfterZoom!.y + mapAfterZoom!.height * 0.85;
      await page.mouse.move(bgX, bgY);
      await page.mouse.down();
      await page.mouse.move(bgX + 30, bgY + 20, { steps: 6 });
      await page.mouse.up();
      const afterPan = await hallTile.boundingBox();
      expect(
        Math.abs((afterPan?.x ?? 0) - (beforePan?.x ?? 0)) +
          Math.abs((afterPan?.y ?? 0) - (beforePan?.y ?? 0)),
      ).toBeGreaterThan(5);
      await page.getByTestId('location-map-zoom-fit').click();
      await expect(map).toHaveAttribute('data-zoom', '1.00');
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

      // Одиночная сцена той же главы добавляется в свободную клетку холста.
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
      // Свободная клетка ищется в холсте 48×32, а не в bbox сцен: Camp встаёт
      // во второй ряд под Hall (x 16, y 8), а не за правый край.
      await page.getByTestId('location-add-scene').click();
      await expect(campRow).toContainText('Background differs');
      await expect(campRow.getByTestId('add-scene-add')).toHaveCount(0);
      await campRow.getByTestId('add-scene-match').click();
      await expect(addDialog).toHaveCount(0);
      await expect(row(campId)).toContainText('x 16 · y 8');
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

      // Новая сцена: пресет размера 16×12, в локации наследуются размер клетки
      // и фон локации, сцена сразу встаёт в свободную клетку и открывается.
      await page.getByTestId('location-new-scene').click();
      const createDialog = page.getByTestId('scene-create-dialog');
      await expect(createDialog).toContainText(
        'inherits its cell size and background',
      );
      await expect(page.getByTestId('scene-grid-preset-24x16')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByTestId('scene-grid-preset-16x12').click();
      await expect(page.getByTestId('scene-grid-preset-16x12')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await createDialog.getByLabel('Scene name').fill('Storeroom');
      await page.getByTestId('scene-create-submit').click();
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
        cols: 16,
        rows: 12,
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
      // 20 сцен 12×10 в 5 колонок × 4 ряда помещаются только в холст 72×48.
      const scratch = await seedScratchParty(page, context, {
        chapters: ['Chapter One'],
        locations: [
          {
            chapter: 0,
            name: 'Packed hall',
            cols: 72,
            rows: 48,
            scenes: Array.from({ length: 20 }, (_, index) => ({
              name: `Chamber ${index + 1}`,
              grid: { cols: 12, rows: 10, unit: 'ft' as const, size: 5 },
              x: (index % 5) * 12,
              y: Math.floor(index / 5) * 10,
            })),
          },
        ],
      });
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Packed hall');
      await expect(page.getByTestId('location-map')).toHaveAttribute(
        'data-cols',
        '72',
      );
      await expect(page.getByTestId('location-map')).toHaveAttribute(
        'data-rows',
        '48',
      );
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

  test(
    'desktop: авто-раскладка не ломает раскладку, если сцены не влезают',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      // «Small hall» 48×32: две сцены 24×16 и три 16×12; в сетку 2 колонки
      // нужно 48×40 — не влезает, сообщение предлагает 72×48.
      // «Large hall» 72×48: пять 24×16 — сетка в 3 колонки влезает и двигает
      // только Delta (48,16) → (24,16).
      const smallScenes = [
        { name: 'Hall', grid: { cols: 24, rows: 16 }, x: 0, y: 0 },
        { name: 'East chamber', grid: { cols: 24, rows: 16 }, x: 24, y: 0 },
        { name: 'Cellar', grid: { cols: 16, rows: 12 }, x: 0, y: 16 },
        { name: 'Storeroom', grid: { cols: 16, rows: 12 }, x: 16, y: 16 },
        { name: 'Alcove', grid: { cols: 16, rows: 12 }, x: 32, y: 16 },
      ];
      const largeScenes = [
        { name: 'Alpha', grid: { cols: 24, rows: 16 }, x: 48, y: 0 },
        { name: 'Beta', grid: { cols: 24, rows: 16 }, x: 0, y: 0 },
        { name: 'Gamma', grid: { cols: 24, rows: 16 }, x: 24, y: 0 },
        { name: 'Delta', grid: { cols: 24, rows: 16 }, x: 48, y: 16 },
        { name: 'Epsilon', grid: { cols: 24, rows: 16 }, x: 0, y: 16 },
      ];
      const scratch = await seedScratchParty(page, context, {
        chapters: ['Chapter One'],
        locations: [
          {
            chapter: 0,
            name: 'Small hall',
            cols: 48,
            rows: 32,
            scenes: smallScenes,
          },
          {
            chapter: 0,
            name: 'Large hall',
            cols: 72,
            rows: 48,
            scenes: largeScenes,
          },
        ],
      });
      const listJson = async () =>
        (await (
          await page.request.get(`/api/parties/${scratch.partyId}/scenes`)
        ).json()) as {
          scenesRev: number;
          locations: Array<{
            name: string;
            scenes: Array<{ sceneId: string; x: number; y: number }>;
          }>;
        };
      const placementsOf = (
        body: Awaited<ReturnType<typeof listJson>>,
        locationName: string,
      ) => {
        const location = body.locations.find(
          (item) => item.name === locationName,
        );
        return new Map(
          (location?.scenes ?? []).map((item) => [item.sceneId, item]),
        );
      };

      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Small hall');
      await expectMapPreviewsReady(page, 5);
      const before = await listJson();
      const beforeSmall = placementsOf(before, 'Small hall');

      await page.getByTestId('location-edit-layout').click();
      await page.getByTestId('location-auto-grid').click();
      await expect(page.getByTestId('layout-error')).toContainText(
        'need 48×40 cells',
      );
      await expect(page.getByTestId('layout-error')).toContainText(
        'canvas is 48×32',
      );
      await expect(page.getByTestId('layout-error')).toContainText('72×48');
      await page.getByTestId('location-auto-row').click();
      await expect(page.getByTestId('layout-error')).toContainText(
        'need 96×16 cells',
      );
      await page.getByTestId('location-auto-column').click();
      await expect(page.getByTestId('layout-error')).toContainText(
        'need 24×68 cells',
      );
      const after = await listJson();
      // Ни одного PATCH: ревизия и позиции не изменились.
      expect(after.scenesRev).toBe(before.scenesRev);
      expect(placementsOf(after, 'Small hall')).toEqual(beforeSmall);

      await page.getByTestId('location-edit-layout').click();
      await page.getByTestId('location-back').click();
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await openLocationOverview(page, 'Large hall');
      await expectMapPreviewsReady(page, 5);
      await page.getByTestId('location-edit-layout').click();
      await page.getByTestId('location-auto-grid').click();
      await expect(page.getByTestId('layout-error')).toHaveCount(0);
      const deltaRow = page
        .getByTestId('location-scene-row')
        .filter({ hasText: 'Delta' });
      await expect(deltaRow.getByTestId('location-scene-x')).toHaveValue('24');
      await expect(deltaRow.getByTestId('location-scene-y')).toHaveValue('16');
      const expectedPlacements = [
        [48, 0],
        [0, 0],
        [24, 0],
        [24, 16],
        [0, 16],
      ];
      // Авто-раскладка показывается на карте оптимистично, а сохраняется
      // PATCH-ем: поля X/Y уже показывают цель, когда запрос ещё в пути.
      // API-снимок читаем, только когда сервер догнал ожидаемые позиции;
      // иначе под нагрузкой можно поймать прежнюю раскладку (Delta на 48,16).
      await expect
        .poll(async () => {
          const body = await listJson();
          return [...placementsOf(body, 'Large hall').values()].map((item) => [
            item.x,
            item.y,
          ]);
        })
        .toEqual(expectedPlacements);
      const arranged = await listJson();
      const large = placementsOf(arranged, 'Large hall');
      expect(large.size).toBe(5);
      // Остальные сцены остались на местах: сетка в 3 колонки сдвинула Delta.
      const placements = [...large.values()].map((item) => [item.x, item.y]);
      expect(placements).toEqual(expectedPlacements);

      // В ряд и в колонку пять 24×16 не влезают и тоже ничего не двигают.
      await page.getByTestId('location-auto-row').click();
      await expect(page.getByTestId('layout-error')).toContainText(
        'need 120×16 cells',
      );
      await page.getByTestId('location-auto-column').click();
      await expect(page.getByTestId('layout-error')).toContainText(
        'need 24×80 cells',
      );
      const unchanged = await listJson();
      expect(unchanged.scenesRev).toBe(arranged.scenesRev);
      expect(placementsOf(unchanged, 'Large hall')).toEqual(large);

      await page.getByTestId('location-edit-layout').click();
      await expect(deltaRow.getByTestId('location-scene-position')).toHaveText(
        'x 24 · y 16',
      );
    },
  );

  test(
    'desktop: переходы — стрелки, список, добавление, правка и удаление',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedCryptParty(page, context);
      const hallId = scratch.sceneIds.Hall;
      const eastId = scratch.sceneIds['East chamber'];
      await openScratchScenesTab(page, scratch.partyId);
      await openLocationOverview(page, 'Flooded crypt');
      await expectMapPreviewsReady(page, 2);
      const map = page.getByTestId('location-map');
      const sceneOf = async (sceneId: string) => {
        const response = await page.request.get(
          `/api/parties/${scratch.partyId}/scenes/${sceneId}`,
        );
        expect(response.ok()).toBe(true);
        const body = (await response.json()) as {
          scene: {
            portals?: Array<{
              id: string;
              targetSceneId: string;
              x: number;
              y: number;
              label?: string;
            }>;
          };
        };
        return body.scene;
      };
      // Тянем ручку перехода к точке в клетках холста 48×32: карта сама
      // переведёт её в локальные координаты исходной сцены, зажмёт и округлит.
      const dragPortalHandle = async (
        locator: Locator,
        mapBox: { x: number; y: number; width: number; height: number },
        cellX: number,
        cellY: number,
      ) => {
        const box = await locator.boundingBox();
        expect(box, 'ручка перехода видна').not.toBeNull();
        await page.mouse.move(
          box!.x + box!.width / 2,
          box!.y + box!.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(
          mapBox.x + (cellX / 48) * mapBox.width,
          mapBox.y + (cellY / 32) * mapBox.height,
          { steps: 10 },
        );
        await expect(locator).toHaveAttribute('data-dragging', 'true');
        await page.mouse.up();
        await expect(locator).not.toHaveAttribute('data-dragging', 'true');
      };
      // Переходов ещё нет: пустое состояние и ни одной стрелки.
      await expect(page.getByTestId('location-portals-empty')).toBeVisible();
      await expect(page.getByTestId('location-portal-row')).toHaveCount(0);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(0);

      // Источник по умолчанию — выбранная сцена; цель — другая сцена.
      await page
        .locator(`[data-testid="location-map-tile"][data-scene-id="${eastId}"]`)
        .click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'East chamber',
      );
      await page.getByTestId('location-portal-add').click();
      const dialog = page.getByTestId('location-portal-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId('portal-source')).toHaveText(
        'East chamber',
      );
      await expect(page.getByTestId('portal-target')).toHaveText('Hall');
      await page.getByTestId('portal-label').fill('To the hall');
      await page.getByTestId('portal-x').fill('2');
      await page.getByTestId('portal-y').fill('4');
      await page.getByTestId('portal-save').click();
      await expect(dialog).toHaveCount(0);

      const rows = page.getByTestId('location-portal-row');
      await expect(rows).toHaveCount(1);
      await expect(
        rows.first().getByTestId('location-portal-route'),
      ).toHaveText('East chamber → Hall');
      await expect(
        rows.first().getByTestId('location-portal-caption'),
      ).toHaveText('To the hall');
      await expect(page.getByTestId('location-portal-link')).toHaveCount(1);
      await expect(page.getByTestId('location-portal-link')).toHaveAttribute(
        'data-source-scene-id',
        eastId,
      );
      await expect(page.getByTestId('location-portal-link')).toHaveAttribute(
        'data-target-scene-id',
        hallId,
      );
      await expect(page.getByTestId('location-portal-label')).toHaveText(
        'To the hall',
      );
      const portalId = await rows.first().getAttribute('data-portal-id');
      expect(portalId).toBeTruthy();
      const eastAfterCreate = await sceneOf(eastId);
      expect(eastAfterCreate.portals).toEqual([
        {
          id: portalId!,
          targetSceneId: hallId,
          x: 2,
          y: 4,
          label: 'To the hall',
        },
      ]);

      // Ручка перехода: маркер в точке портала, drag мышкой сохраняет
      // локальные координаты East chamber (16,0 на холсте 48×32).
      const handle = page.locator(
        `[data-testid="location-portal-handle"][data-portal-id="${portalId}"]`,
      );
      await expect(handle).toHaveCount(1);
      await expect(handle).toHaveAttribute('data-source-scene-id', eastId);
      await expect(handle).toHaveAttribute(
        'aria-label',
        'Drag portal “East chamber → Hall”',
      );
      await expect(handle).toHaveAttribute('data-x', '2');
      await expect(handle).toHaveAttribute('data-y', '4');
      const mapForDrag = await map.boundingBox();
      expect(mapForDrag).not.toBeNull();
      // Цель — локальная точка (5, 6.5): canvas (21, 6.5). Шаг 0.5 и clamp
      // по сетке 12×8 делает сама карта.
      await dragPortalHandle(handle, mapForDrag!, 21, 6.5);
      await expect(handle).toHaveAttribute('data-x', '5');
      await expect(handle).toHaveAttribute('data-y', '6.5');
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'East chamber',
      );
      await expect
        .poll(async () => (await sceneOf(eastId)).portals)
        .toEqual([
          {
            id: portalId!,
            targetSceneId: hallId,
            x: 5,
            y: 6.5,
            label: 'To the hall',
          },
        ]);
      // Стрелка и подпись остались на месте, плитки не сдвинулись.
      await expect(page.getByTestId('location-portal-link')).toHaveCount(1);
      await expect(page.getByTestId('location-portal-label')).toHaveText(
        'To the hall',
      );

      // Клавиатура: стрелки на ручке сдвигают на 0.5 и сохраняют.
      await handle.focus();
      await page.keyboard.press('ArrowRight');
      await expect(handle).toHaveAttribute('data-x', '5.5');
      await expect
        .poll(async () => (await sceneOf(eastId)).portals?.[0]?.x)
        .toBe(5.5);
      await page.keyboard.press('ArrowDown');
      await expect(handle).toHaveAttribute('data-y', '7');
      await expect
        .poll(async () => (await sceneOf(eastId)).portals?.[0]?.y)
        .toBe(7);

      // Правка: источник зафиксирован, меняются подпись и точка.
      await rows.first().getByTestId('location-portal-edit').click();
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId('portal-source')).toBeDisabled();
      await page.getByTestId('portal-label').fill('Back to the hall');
      await page.getByTestId('portal-x').fill('2.5');
      await page.getByTestId('portal-y').fill('8');
      await page.getByTestId('portal-save').click();
      await expect(dialog).toHaveCount(0);
      await expect(rows).toHaveCount(1);
      await expect(
        rows.first().getByTestId('location-portal-caption'),
      ).toHaveText('Back to the hall');
      await expect(page.getByTestId('location-portal-label')).toHaveText(
        'Back to the hall',
      );
      const eastAfterEdit = await sceneOf(eastId);
      expect(eastAfterEdit.portals).toEqual([
        {
          id: portalId!,
          targetSceneId: hallId,
          x: 2.5,
          y: 8,
          label: 'Back to the hall',
        },
      ]);

      // Второй переход из Hall; клик по строке выбирает исходную сцену.
      await page
        .locator(`[data-testid="location-map-tile"][data-scene-id="${hallId}"]`)
        .click();
      await page.getByTestId('location-portal-add').click();
      await expect(page.getByTestId('portal-source')).toHaveText('Hall');
      await expect(page.getByTestId('portal-target')).toHaveText(
        'East chamber',
      );
      await page.getByTestId('portal-label').fill('To the east');
      await page.getByTestId('portal-x').fill('10');
      await page.getByTestId('portal-y').fill('5');
      await page.getByTestId('portal-save').click();
      await expect(dialog).toHaveCount(0);
      await expect(rows).toHaveCount(2);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(2);
      await expect(page.getByTestId('location-portal-label')).toHaveCount(2);
      const hallRow = page.locator(
        `[data-testid="location-portal-row"][data-source-scene-id="${hallId}"]`,
      );
      await page
        .locator(`[data-testid="location-map-tile"][data-scene-id="${eastId}"]`)
        .click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'East chamber',
      );
      await hallRow.getByTestId('location-portal-select').click();
      await expect(page.getByTestId('location-selected-name')).toHaveText(
        'Hall',
      );
      await expect(hallRow).toHaveAttribute('data-selected', 'true');
      const hallAfterCreate = await sceneOf(hallId);
      expect(hallAfterCreate.portals).toHaveLength(1);
      expect(hallAfterCreate.portals?.[0]).toMatchObject({
        targetSceneId: eastId,
        x: 10,
        y: 5,
        label: 'To the east',
      });

      // В режиме расстановки ручки тоже тянутся и не запускают drag плитки:
      // Hall→East переезжает с (10,5) на (4,7.5), сцены остаются на местах.
      const hallPortalId = await hallRow.getAttribute('data-portal-id');
      expect(hallPortalId).toBeTruthy();
      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-layout-hint')).toBeVisible();
      const layoutHandle = page.locator(
        `[data-testid="location-portal-handle"][data-portal-id="${hallPortalId}"]`,
      );
      await expect(layoutHandle).toHaveCount(1);
      const layoutMapBox = await map.boundingBox();
      expect(layoutMapBox).not.toBeNull();
      await dragPortalHandle(layoutHandle, layoutMapBox!, 4, 7.5);
      await expect(layoutHandle).toHaveAttribute('data-x', '4');
      await expect(layoutHandle).toHaveAttribute('data-y', '7.5');
      await expect
        .poll(async () => (await sceneOf(hallId)).portals?.[0])
        .toMatchObject({
          id: hallPortalId!,
          targetSceneId: eastId,
          x: 4,
          y: 7.5,
          label: 'To the east',
        });
      const afterLayoutDrag = (await (
        await page.request.get(`/api/parties/${scratch.partyId}/scenes`)
      ).json()) as {
        locations: Array<{
          name: string;
          scenes: Array<{ sceneId: string; x: number; y: number }>;
        }>;
      };
      expect(
        afterLayoutDrag.locations.find((item) => item.name === 'Flooded crypt')
          ?.scenes,
      ).toEqual([
        { sceneId: hallId, x: 0, y: 0 },
        { sceneId: eastId, x: 16, y: 0 },
      ]);
      await page.getByTestId('location-edit-layout').click();
      await expect(page.getByTestId('location-layout-hint')).toHaveCount(0);

      // Удаление перехода Hall→East и затем East→Hall.
      await hallRow.getByTestId('location-portal-delete').click();
      await expect(rows).toHaveCount(1);
      await expect(page.getByTestId('location-portal-link')).toHaveCount(1);
      const hallAfterDelete = await sceneOf(hallId);
      expect(hallAfterDelete.portals ?? []).toEqual([]);
      await rows.first().getByTestId('location-portal-delete').click();
      await expect(rows).toHaveCount(0);
      await expect(page.getByTestId('location-portals-empty')).toBeVisible();
      await expect(page.getByTestId('location-portal-link')).toHaveCount(0);
      expect((await sceneOf(eastId)).portals ?? []).toEqual([]);

      // Валидация точки: шаг 0.5 и границы исходной сцены; смена источника
      // сбрасывает точку в центр новой сцены и цель — на другую сцену.
      await page.getByTestId('location-portal-add').click();
      await expect(dialog).toBeVisible();
      await page.getByTestId('portal-source').click();
      await page.getByRole('option', { name: 'East chamber' }).click();
      await expect(page.getByTestId('portal-target')).toHaveText('Hall');
      await expect(page.getByTestId('portal-x')).toHaveValue('6');
      await expect(page.getByTestId('portal-y')).toHaveValue('4');
      await page.getByTestId('portal-x').fill('0.3');
      await page.getByTestId('portal-save').click();
      await expect(page.getByTestId('portal-dialog-error')).toContainText(
        'step 0.5',
      );
      await page.getByTestId('portal-x').fill('99');
      await page.getByTestId('portal-save').click();
      await expect(page.getByTestId('portal-dialog-error')).toContainText(
        'step 0.5',
      );
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(rows).toHaveCount(0);

      await expectNoRawI18nKeys(page, 'переходы (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'переходы: axe serious/critical',
      ).toEqual([]);
    },
  );
});
