import { expect, test } from '@playwright/test';

import { openApp, prepare, sheetPath } from './helpers';

test.describe('Sandbox: мобильный лист', () => {
  test(
    'навигация ведёт к секции, поля редактируются',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const warnings: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
      });

      await prepare(context, { account: 'sandboxAdmin' });
      const created = await page.request.post('/api/characters', {
        data: { systemId: 'sandbox', name: 'Sandbox Mobile' },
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

        const info = page.locator('#info-section');
        const editButton = info.getByTestId('sandbox-info-edit');

        // Лист песочницы — набор секций со своим Edit/Save: в просмотре
        // значение это текст, а не `readonly`-поле, поэтому ввода нет.
        await expect(info.getByLabel('Rank', { exact: true })).toHaveCount(0);
        await expect(info).toContainText('Novice');
        await expect(editButton).toBeVisible();

        // «Edit Buttons» в рейле скрывает кнопки правки и возвращает их.
        await nav
          .getByRole('button', { name: 'Edit Buttons', exact: true })
          .click();
        await expect(editButton).toHaveCount(0);
        await nav
          .getByRole('button', { name: 'Edit Buttons', exact: true })
          .click();
        await expect(editButton).toBeVisible();

        // Кнопка секции открывает ввод, Save возвращает чтение.
        await editButton.click();
        const rankField = info.getByLabel('Rank', { exact: true });
        await expect(rankField).toHaveValue('Novice');
        await rankField.fill('Sergeant');
        await info.getByTestId('sandbox-info-save').click();
        await expect(info.getByLabel('Rank', { exact: true })).toHaveCount(0);
        await expect(info.getByText('Sergeant', { exact: true })).toBeVisible();
      } finally {
        await page.request.delete(`/api/characters/${id}`);
      }
    },
  );
});
