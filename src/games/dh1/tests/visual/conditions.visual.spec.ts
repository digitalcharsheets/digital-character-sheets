import { expect, test } from '@playwright/test';

import {
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
} from '../../../../../tests/visual/helpers';

/**
 * ─── LANDMARK: POSITIVE CONDITIONS ────────────────────────────────────────
 * Имплант и благословение — состояния наравне с расстройствами и мутациями:
 * их видно в блоке «Состояние», бейдж не красный, а сам лист с такими
 * записями открывается и переживает сохранение.
 *
 * Записи кладутся через API: фикстура воркера общая с другими снимками, и
 * менять её постоянно нельзя — после проверки `conditions` возвращаются.
 */

interface ApiCondition {
  id: string;
  kind: string;
  name: string;
  severity?: string;
  effect?: string;
  notes?: string;
  source?: string;
}

async function readConditions(
  page: import('@playwright/test').Page,
  id: string,
) {
  const response = await page.request.get('/api/characters');
  expect(response.status(), 'GET /api/characters').toBe(200);
  const all = (await response.json()) as Array<{
    id: string;
    conditions?: ApiCondition[];
  }>;
  const sheet = all.find((character) => character.id === id);
  expect(sheet, 'лист из фикстуры виден в API').toBeTruthy();
  return sheet!.conditions ?? [];
}

test.describe('положительные состояния dh1', { tag: '@plugin:dh1' }, () => {
  test(
    'имплант и благословение видны в блоке «Состояние»',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      const original = await readConditions(page, id);

      const seeded: ApiCondition[] = [
        {
          id: 'condition-implant-1',
          kind: 'implant',
          name: 'Cortical implant',
          source: 'manual',
        },
        {
          id: 'condition-blessing-1',
          kind: 'blessing',
          name: 'Emperor’s blessing',
          source: 'manual',
        },
      ];
      const seededResponse = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { conditions: [...original, ...seeded] },
      });
      expect(seededResponse.status(), 'подготовка состояний').toBe(200);

      await openApp(page, sheetPath(id));

      const section = page.locator('#info-section');
      const implant = section.getByText('Implant', { exact: true }).first();
      const blessing = section.getByText('Blessing', { exact: true }).first();
      await expect(implant).toBeVisible();
      await expect(blessing).toBeVisible();
      await expect(
        section.getByText('Cortical implant', { exact: true }),
      ).toBeVisible();
      await expect(
        section.getByText('Emperor’s blessing', { exact: true }),
      ).toBeVisible();

      // Бейдж положительного типа — soft-пара success, а не «проблемный».
      await expect(implant).toHaveClass(/bg-success-soft/);
      await expect(blessing).toHaveClass(/bg-success-soft/);

      // Порядок строк меняется в обычном просмотре: ручки есть без кнопки
      // «Редактировать», клавиатура идёт через тот же activator, что мышь.
      const rows = section.locator('[data-sortable-id]');
      const rowCount =
        original.filter((condition) => condition.name.trim() !== '').length +
        seeded.length;
      await expect(rows).toHaveCount(rowCount);
      const handles = section.getByTestId('reorder-handle');
      await expect(handles).toHaveCount(rowCount);

      const before = await rows.allTextContents();
      const expected = [
        ...before.slice(0, rowCount - 2),
        before[rowCount - 1],
        before[rowCount - 2],
      ];

      const lastHandle = handles.nth(rowCount - 1);
      await lastHandle.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(150);
      const savedOrder = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await page.keyboard.press('Space');
      await savedOrder;

      await expect.poll(() => rows.allTextContents()).toEqual(expected);

      // Порядок — часть листа, а не только экрана: он переживает перезагрузку.
      await page.reload();
      await expect.poll(() => rows.allTextContents()).toEqual(expected);

      const restored = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { conditions: original },
      });
      expect(restored.status(), 'возврат состояний').toBe(200);
    },
  );
});
