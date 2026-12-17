import { expect, test } from '@playwright/test';

import {
  expectViewMode,
  gameCharacterId,
  leaveEditMode,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';

/**
 * ─── LANDMARK: CUSTOM RESOURCE ORDER ──────────────────────────────────────
 * Порядок пользовательских ресурсов — часть листа, но переставлять их можно
 * только в правке: в просмотре ручек нет, чтобы случайное касание на
 * телефоне не меняло порядок. В правке строки становятся полями ввода,
 * поэтому сохранённый порядок проверяем после выхода в просмотр и
 * перезагрузки. Порядок возвращается как был: лист общий со снимками.
 */

interface ApiResource {
  id: string;
  description: string;
}

test.describe(
  'перестановка пользовательских ресурсов dh2',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'в просмотре ручек нет, клавиатура в правке сохраняет порядок ресурсов',
      { tag: ['@fast', '@desktop'] },
      async ({ page, context }) => {
        await prepare(context);
        const id = gameCharacterId('dh2');
        const listResponse = await page.request.get('/api/characters');
        const all = (await listResponse.json()) as Array<{
          id: string;
          customResources?: ApiResource[];
        }>;
        const original = all.find((entry) => entry.id === id)?.customResources;
        expect(original, 'в фикстуре есть ресурсы').toBeTruthy();
        expect(
          original!.length,
          'для перестановки нужно больше одной строки',
        ).toBeGreaterThan(1);

        await openApp(page, sheetPath(id));
        await expectViewMode(page);
        const block = page.getByTestId('custom-resources');
        const rows = block.locator('[data-sortable-id]');
        await expect(rows).toHaveCount(original!.length);
        await expect(rows.first()).toContainText(original![0].description);
        // Просмотр статичен: обёртки строк и `data-sortable-id` на месте, а
        // ручек перетаскивания нет.
        await expect(block.getByTestId('reorder-handle')).toHaveCount(0);

        await startEditing(page);
        await expect(block.getByTestId('reorder-handle')).toHaveCount(
          original!.length,
        );
        await rows.first().getByTestId('reorder-handle').focus();
        // Space — взять, стрелка — переместить, Space — отпустить (dnd-kit).
        await page.keyboard.press('Space');
        await page.waitForTimeout(150);
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(150);
        const saved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await page.keyboard.press('Space');
        await saved;

        const expectedIds = [
          original![1].id,
          original![0].id,
          ...original!.slice(2).map((resource) => resource.id),
        ];
        await expect
          .poll(async () => {
            const after = (await (
              await page.request.get('/api/characters')
            ).json()) as Array<{
              id: string;
              customResources?: ApiResource[];
            }>;
            return after
              .find((entry) => entry.id === id)
              ?.customResources?.map((resource) => resource.id);
          })
          .toEqual(expectedIds);

        // Выходим в просмотр и перезагружаем лист: порядок должен прийти с
        // сервера, а не остаться только в черновике.
        await leaveEditMode(page, 'save');
        await expectViewMode(page);
        await openApp(page, sheetPath(id));
        await expectViewMode(page);
        await expect(block.getByTestId('reorder-handle')).toHaveCount(0);
        const expectedOrder = [
          original![1],
          original![0],
          ...original!.slice(2),
        ];
        await expect
          .poll(() => rows.allTextContents())
          .toEqual(
            expectedOrder.map((resource) =>
              expect.stringContaining(resource.description),
            ),
          );

        const restored = await page.request.put(`/api/characters/${id}`, {
          headers: { 'If-Match': '*' },
          data: { customResources: original },
        });
        expect(restored.status(), 'возврат порядка ресурсов').toBe(200);
      },
    );
  },
);
