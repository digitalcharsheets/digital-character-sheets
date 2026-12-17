import { expect, test } from '@playwright/test';

import {
  expectViewMode,
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';

/**
 * ─── LANDMARK: WEAPON ORDER ────────────────────────────────────────────────
 * Оружие переставляется перетаскиванием в режиме правки. Снаряжённые и
 * «Не экипировано» — один видимый список: бросок на элемент другой группы
 * переносит оружие туда и меняет флаг «Снаряжено» (решение владельца).
 * Кнопка «Добавить оружие» стоит над списком, а не под ним.
 *
 * В просмотре ручек и dashed-зон нет: пустая группа показывает нейтральную
 * надпись, а не приглашение перетащить. Зоны броска появляются только после
 * входа в правку.
 *
 * Порядок и флаги возвращаются как были: лист общий с другими снимками.
 */

test.describe('оружие dh1', { tag: '@plugin:dh1' }, () => {
  test(
    'перенос через границу групп и кнопка добавления сверху',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      const listResponse = await page.request.get('/api/characters');
      const all = (await listResponse.json()) as Array<{
        id: string;
        equipment?: {
          weapons?: {
            melee?: Array<{ id: string; name?: string; equipped?: boolean }>;
            ranged?: Array<{ id: string; name?: string; equipped?: boolean }>;
          };
        };
      }>;
      const original = all.find((entry) => entry.id === id)?.equipment;
      const originalRanged = original?.weapons?.ranged ?? [];
      const rifle = originalRanged.find(
        (weapon) => weapon.name === 'Hunting rifle',
      );
      expect(rifle, 'в фикстуре есть Hunting rifle').toBeTruthy();

      await openApp(page, sheetPath(id));
      await expectViewMode(page);

      const ranged = page.locator('[data-testid="ranged-weapons"]');
      // В просмотре ручек нет: перестановка доступна только в правке.
      await expect(ranged.getByTestId('reorder-handle')).toHaveCount(0);
      await page.getByTestId('unequipped-ranged-trigger').click();

      const cards = ranged.locator('[data-sortable-id]');
      await expect(cards).toHaveCount(originalRanged.length);

      // Кнопка добавления видна уже в просмотре и стоит над списком.
      const add = ranged.getByTestId('add-ranged-weapon');
      await expect(add, 'кнопка добавления видна в просмотре').toBeVisible();
      const addBox = await add.boundingBox();
      const firstCardBox = await cards.first().boundingBox();
      expect(addBox, 'кнопка добавления видна').not.toBeNull();
      expect(firstCardBox, 'первая карточка видна').not.toBeNull();
      expect(addBox!.y, 'кнопка «Добавить» выше первой карточки').toBeLessThan(
        firstCardBox!.y,
      );

      // Перестановка — через единую правку: после drop черновик уходит
      // автосохранением по паузе.
      await startEditing(page);
      const rifleCard = ranged.locator(`[data-sortable-id="${rifle!.id}"]`);
      await rifleCard.getByTestId('reorder-handle').focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(150);
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await page.keyboard.press('Space');
      await saved;

      // Оружие переехало в снаряжённые: флаг в листе и чекбокс в карточке.
      const after = await page.request.get('/api/characters');
      const updated = (await after.json()) as Array<{
        id: string;
        equipment?: {
          weapons?: { ranged?: Array<{ name: string; equipped?: boolean }> };
        };
      }>;
      const moved = updated
        .find((entry) => entry.id === id)
        ?.equipment?.weapons?.ranged?.find(
          (weapon) => weapon.name === 'Hunting rifle',
        );
      expect(moved?.equipped, 'перенос через границу групп').toBe(true);
      await expect(
        rifleCard.getByRole('checkbox'),
        'чекбокс «Снаряжено» отражает флаг',
      ).toBeChecked();

      // Возвращаем оружие и флаги как было.
      const restored = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { equipment: original },
      });
      expect(restored.status(), 'возврат снаряжения').toBe(200);
    },
  );

  test(
    'бросок в пустую группу меняет экипировку в обе стороны',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      const listResponse = await page.request.get('/api/characters');
      const all = (await listResponse.json()) as Array<{
        id: string;
        equipment?: {
          weapons?: { melee?: Array<{ id: string; equipped?: boolean }> };
        };
      }>;
      const original = all.find((entry) => entry.id === id)?.equipment;
      const originalMelee = original?.weapons?.melee ?? [];
      const equippedWeapon = originalMelee.find((weapon) => weapon.equipped);
      expect(
        equippedWeapon,
        'в фикстуре есть экипированное оружие',
      ).toBeTruthy();
      expect(
        originalMelee.filter((weapon) => !weapon.equipped),
        'группа «не экипировано» пуста',
      ).toHaveLength(0);

      await openApp(page, sheetPath(id));
      await expectViewMode(page);
      const equipment = page.locator('#equipment-section');
      const melee = page.locator('[data-testid="melee-weapons"]');
      const card = melee.locator(`[data-sortable-id="${equippedWeapon!.id}"]`);
      const unequippedZone = melee.locator(
        '[data-drop-zone-id="melee-unequipped-drop-zone"]',
      );

      // В просмотре ручек и dashed-зон нет: пустая группа показывает
      // нейтральную надпись вместо приглашения к перетаскиванию.
      await expect(equipment.getByTestId('reorder-handle')).toHaveCount(0);
      await expect(equipment.getByTestId('drop-zone')).toHaveCount(0);
      await expect(unequippedZone).toHaveCount(0);
      await expect(
        melee.getByText('No weapons.', { exact: true }),
      ).toBeVisible();

      // Правка возвращает ручки и dashed-зону пустой группы: она и есть цель
      // броска.
      await startEditing(page);
      await expect(card.getByTestId('reorder-handle')).toBeVisible();
      await expect(unequippedZone).toBeVisible();
      await card.getByTestId('reorder-handle').focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      const unequipped = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await page.keyboard.press('Space');
      await unequipped;

      const afterUnequip = (await (
        await page.request.get('/api/characters')
      ).json()) as Array<{
        id: string;
        equipment?: {
          weapons?: { melee?: Array<{ id: string; equipped?: boolean }> };
        };
      }>;
      const dropped = afterUnequip
        .find((entry) => entry.id === id)
        ?.equipment?.weapons?.melee?.find(
          (weapon) => weapon.id === equippedWeapon!.id,
        );
      expect(dropped?.equipped, 'бросок в «Не экипировано» снял флаг').toBe(
        false,
      );
      await expect(melee.getByTestId('unequipped-melee-trigger')).toContainText(
        '1',
      );
      // Бросок в свёрнутую группу раскрывает её, иначе карточка «исчезает».
      await expect(
        melee.getByTestId('unequipped-melee-trigger'),
      ).toHaveAttribute('aria-expanded', 'true');
      await page.waitForTimeout(300);

      // Теперь снаряжённая группа пуста: бросаем карточку обратно вверх,
      // на её dashed-зону. Обратный бросок в верхнюю зону проверяем
      // указателем: в правке карточка выше, и клавиатурный coordinate getter
      // dnd-kit не доводит фокус до зоны над высокой карточкой; клавиатурный
      // бросок в пустую группу ниже уже проверен выше.
      const equippedZone = melee.locator(
        '[data-drop-zone-id="melee-equipped-drop-zone"]',
      );
      await expect(equippedZone).toBeVisible();
      const unequippedCard = melee.locator(
        `[data-sortable-id="${equippedWeapon!.id}"]`,
      );
      await expect(unequippedCard).toBeVisible();
      const handle = unequippedCard.getByTestId('reorder-handle');
      const handleBox = await handle.boundingBox();
      const zoneBox = await equippedZone.boundingBox();
      expect(handleBox, 'ручка карточки видна').not.toBeNull();
      expect(zoneBox, 'зона снаряжённой группы видна').not.toBeNull();
      const equipped = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await page.mouse.move(
        handleBox!.x + handleBox!.width / 2,
        handleBox!.y + handleBox!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        handleBox!.x + handleBox!.width / 2,
        handleBox!.y + handleBox!.height / 2 - 20,
        { steps: 5 },
      );
      await page.mouse.move(
        zoneBox!.x + zoneBox!.width / 2,
        zoneBox!.y + zoneBox!.height / 2,
        { steps: 10 },
      );
      await page.waitForTimeout(200);
      await page.mouse.up();
      await equipped;

      await expect
        .poll(async () => {
          const [character] = (await (
            await page.request.get('/api/characters')
          ).json()) as Array<{
            id: string;
            equipment?: {
              weapons?: {
                melee?: Array<{ id: string; equipped?: boolean }>;
              };
            };
          }>;
          return character?.equipment?.weapons?.melee?.find(
            (weapon) => weapon.id === equippedWeapon!.id,
          )?.equipped;
        })
        .toBe(true);

      // Возвращаем снаряжение как было.
      const restored = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { equipment: original },
      });
      expect(restored.status(), 'возврат снаряжения').toBe(200);
    },
  );
});
