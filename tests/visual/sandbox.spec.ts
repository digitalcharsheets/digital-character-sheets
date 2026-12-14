import { expect, test } from '@playwright/test';

import {
  editModeToggle,
  expectViewMode,
  leaveEditMode,
  openApp,
  openMobileSection,
  prepare,
  sheetPath,
  startEditing,
} from './helpers';

test.describe('Sandbox: мобильный лист', () => {
  test(
    'навигация, единый тумблер правки и автосохранение',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const warnings: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
      });

      await prepare(context, { account: 'sandboxAdmin' });
      const created = await page.request.post('/api/characters', {
        data: {
          systemId: 'sandbox',
          name: 'Sandbox Mobile',
          // Один предмет в исходном листе: в просмотре список не пустой,
          // поэтому счётчик строк до/после Add однозначен.
          items: [
            {
              id: 'item-rope',
              name: 'Rope',
              qty: 1,
              weight: 2,
              status: 'carried',
              notes: '',
            },
          ],
        },
      });
      expect([200, 201]).toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      try {
        await openApp(page, sheetPath(id));
        await expect(page.getByTestId('sandbox-sheet')).toBeVisible();

        const nav = page.getByRole('navigation');
        // Подпись пункта рейла берётся из `sandbox.infoSection` («Character»):
        // после пересборки песочницы секции называются по-своему, а не
        // заголовком плагина.
        await nav
          .getByRole('button', { name: 'Character', exact: true })
          .click();
        await expect(page.locator('#info-section')).toHaveCount(1);
        expect(warnings.join(' ')).not.toContain('[sheet]');

        // Плагин объявляет пункт «Notes» сам, поэтому ядро не добавляет
        // второй: иначе в рейле две кнопки с одним именем и одной целью.
        await expect(
          nav.getByRole('button', { name: 'Notes', exact: true }),
        ).toHaveCount(1);

        // По-блочных Edit/Save у песочницы больше нет, старый тумблер
        // «Edit Buttons» тоже ушёл: правка одна на лист.
        await expect(
          page.locator(
            '[data-testid^="sandbox-"][data-testid$="-edit"], [data-testid^="sandbox-"][data-testid$="-save"]',
          ),
        ).toHaveCount(0);
        await expect(
          nav.getByRole('button', { name: 'Edit Buttons', exact: true }),
        ).toHaveCount(0);

        // В просмотре значение — текст, поля ввода нет; тумблер один и он в рейле.
        await expectViewMode(page);
        const toggle = editModeToggle(page);
        await expect(toggle).toHaveCount(1);
        await expect(nav.getByTestId('edit-mode-toggle')).toBeVisible();
        await expect(
          page.getByRole('banner').getByTestId('edit-mode-toggle'),
        ).toHaveCount(0);
        const info = page.locator('#info-section');
        await expect(info.getByLabel('Rank', { exact: true })).toHaveCount(0);
        await expect(info).toContainText('Novice');

        // Add в просмотре включает правку и создаёт пустую строку; пустой
        // элемент не уходит в лист и исчезает после выхода.
        await openMobileSection(page, 'Items', 'collection-section');
        const collection = page.locator('#collection-section');
        const addItem = collection.getByTestId('sandbox-add-item');
        await expect(addItem).toBeVisible();
        const itemsBefore = await collection
          .locator('[data-testid="sandbox-item-list"] li')
          .count();
        await addItem.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await expect(toggle).toHaveAttribute('aria-label', 'Done');
        const nameInputs = collection.locator('input[aria-label="Name"]');
        await expect(nameInputs).toHaveCount(itemsBefore + 1);
        await expect(nameInputs.last()).toHaveValue('');
        await leaveEditMode(page, 'discard');
        await expectViewMode(page);
        await expect(
          collection.locator('[data-testid="sandbox-item-list"] li'),
        ).toHaveCount(itemsBefore);

        // «Готово» и автосохранение: поле уходит на сервер по паузе, после
        // выхода значение снова в просмотре.
        await openMobileSection(page, 'Character', 'info-section');
        await startEditing(page);
        await expect(toggle).toHaveAttribute('aria-label', 'Done');
        const rankField = info.getByLabel('Rank', { exact: true });
        await expect(rankField).toHaveValue('Novice');
        const saved = page.waitForResponse(
          (response) =>
            response.url().includes('/api/characters/') &&
            response.request().method() === 'PUT',
          { timeout: 15_000 },
        );
        await rankField.fill('Sergeant');
        expect((await saved).ok(), 'автосохранение поля').toBe(true);
        await leaveEditMode(page, 'save');
        await expectViewMode(page);
        await expect(info.getByLabel('Rank', { exact: true })).toHaveCount(0);
        await expect(info.getByText('Sergeant', { exact: true })).toBeVisible();

        // Значение пережило перезагрузку: правка записалась, а не осталась
        // локальным черновиком.
        await openApp(page, sheetPath(id));
        await expect(page.getByTestId('sandbox-sheet')).toBeVisible();
        await expectViewMode(page);
        await openMobileSection(page, 'Character', 'info-section');
        await expect(
          page.locator('#info-section').getByText('Sergeant', { exact: true }),
        ).toBeVisible();
      } finally {
        await page.request.delete(`/api/characters/${id}`);
      }
    },
  );
});
