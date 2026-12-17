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
 * ─── LANDMARK: POSITIVE CONDITIONS ────────────────────────────────────────
 * Имплант и благословение — состояния наравне с расстройствами и мутациями:
 * их видно в блоке «Состояние», бейдж не красный, а сам лист с такими
 * записями открывается и переживает сохранение.
 *
 * Порядок состояний меняется только в режиме правки: в просмотре строки
 * статичны и ручек нет. После перестановки и перезагрузки порядок остаётся
 * тем же — уже в просмотре.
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
      await expectViewMode(page);

      const section = page.locator('#info-section:visible').first();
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

      // Просмотр: строки статичны, ручек нет.
      const rowCount =
        original.filter((condition) => condition.name.trim() !== '').length +
        seeded.length;
      const viewRows = section.locator('ul > li');
      await expect(viewRows).toHaveCount(rowCount);
      await expect(section.getByTestId('reorder-handle')).toHaveCount(0);

      const before = await viewRows.allTextContents();
      const expected = [
        ...before.slice(0, rowCount - 2),
        before[rowCount - 1],
        before[rowCount - 2],
      ];

      // Перестановка — только в правке: там строки становятся формами, а
      // ручка последней записи поднимает её над предыдущей.
      await startEditing(page);
      const entries = section.getByTestId('condition-entry');
      await expect(entries).toHaveCount(rowCount);
      const handles = section.getByTestId('reorder-handle');
      await expect(handles).toHaveCount(rowCount);
      await handles.nth(rowCount - 1).focus();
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

      // Порядок — часть листа, а не только экрана: после перезагрузки он
      // виден в просмотре, и ручек там снова нет.
      await page.reload();
      await page.waitForLoadState('networkidle');
      const reloaded = page.locator('#info-section:visible').first();
      await expect
        .poll(() => reloaded.locator('ul > li').allTextContents())
        .toEqual(expected);
      await expect(reloaded.getByTestId('reorder-handle')).toHaveCount(0);

      const restored = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { conditions: original },
      });
      expect(restored.status(), 'возврат состояний').toBe(200);
    },
  );
});
