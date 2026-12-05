import { expect, test } from '@playwright/test';

import {
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
} from '../../../../../tests/visual/helpers';

/**
 * ─── LANDMARK: CUSTOM RESOURCE ORDER ──────────────────────────────────────
 * Порядок пользовательских ресурсов — часть листа: строки переставляются
 * ручкой, как инвентарь и оружие, и новый порядок уходит в сохранение сразу,
 * без режима правки. Порядок возвращается как был: лист общий со снимками.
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
      'клавиатура сохраняет порядок ресурсов',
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
        const block = page.getByTestId('custom-resources');
        const rows = block.locator('[data-sortable-id]');
        await expect(rows).toHaveCount(original!.length);
        await expect(rows.first()).toContainText(original![0].description);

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
        await expect
          .poll(() => rows.allTextContents())
          .toEqual([
            expect.stringContaining(original![1].description),
            expect.stringContaining(original![0].description),
            ...original!
              .slice(2)
              .map((resource) => expect.stringContaining(resource.description)),
          ]);

        const restored = await page.request.put(`/api/characters/${id}`, {
          headers: { 'If-Match': '*' },
          data: { customResources: original },
        });
        expect(restored.status(), 'возврат порядка ресурсов').toBe(200);
      },
    );
  },
);
