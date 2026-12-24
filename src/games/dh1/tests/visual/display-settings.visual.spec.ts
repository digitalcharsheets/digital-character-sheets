import { expect, test } from '@playwright/test';

import {
  editModeToggle,
  expectViewMode,
  gameCharacterId,
  leaveEditMode,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from '../../../../../tests/visual/helpers';
import { readGuestShare } from '../../../../../tests/visual/state';

/**
 * ─── LANDMARK: DISPLAY SETTINGS ────────────────────────────────────────────
 * «Скрыть заметки» — общая настройка листа, значит действовать должна на
 * всех секциях и на обоих раскладках (desktop и компактный рейл). Кнопок
 * «Скрыть кнопки правки» больше нет: правка включается одним тумблером в
 * шапке/рее, и он остаётся на месте при скрытых заметках.
 *
 * Заметки возвращаются в конце, чтобы не влиять на другие снимки.
 */

test.describe('настройки показа листа dh1', { tag: '@plugin:dh1' }, () => {
  test(
    'desktop: скрытие заметок не убирает тумблер правки',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveCount(1);

      await page.getByRole('button', { name: 'Hide Notes' }).click();
      await expect(
        page.getByRole('button', { name: /Notes for/ }),
        'заметки скрыты во всех секциях',
      ).toHaveCount(0);

      // Отдельной настройки «скрыть кнопки правки» больше нет.
      await expect(
        page.getByRole('button', { name: 'Edit Buttons' }),
      ).toHaveCount(0);
      await expect(toggle, 'тумблер остаётся на месте').toBeVisible();

      // Тумблер по-прежнему включает единую правку; заметки остаются скрыты.
      await startEditing(page);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(
        page.getByRole('button', { name: /Notes for/ }),
        'заметки скрыты и в правке',
      ).toHaveCount(0);

      await leaveEditMode(page, 'save');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      // Возвращаем настройки как были.
      await page.getByRole('button', { name: 'Show Notes' }).click();
      await expect(
        page.getByRole('button', { name: /Notes for/ }).first(),
      ).toBeVisible();
      await expectViewMode(page);
    },
  );

  test(
    'mobile: в каждой секции скрыты заметки, а тумблер в рейле остаётся',
    { tag: ['@fast', '@mobile'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveCount(1);

      await page.getByRole('button', { name: 'Hide Notes' }).click();
      await expect(toggle, 'тумблер в рейле остаётся').toBeVisible();

      const sections = await page
        .locator('nav button[data-section-id]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-section-id') ?? ''),
        );
      expect(sections.length, 'в компактном рейле есть пункты').toBeGreaterThan(
        0,
      );

      for (const sectionId of sections) {
        await page
          .locator(`nav button[data-section-id="${sectionId}"]`)
          .click();
        await expect(
          page.locator('[data-testid="edit-button"]:visible'),
          `${sectionId}: кнопки правки скрыты`,
        ).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: /Notes for/ }),
          `${sectionId}: заметки скрыты`,
        ).toHaveCount(0);
        await expect(toggle, `${sectionId}: тумблер один`).toHaveCount(1);
      }

      // Тот же тумблер в рейле открывает правку выбранной секции.
      await page.locator('nav button[data-section-id="info-section"]').click();
      await startEditing(page);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(
        page.locator('#info-section:visible input').first(),
      ).toBeVisible();

      await leaveEditMode(page, 'save');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      // Возвращаем заметки и проверяем, что они снова видны в секции навыков.
      await page.getByRole('button', { name: 'Show Notes' }).click();
      await page
        .locator('nav button[data-section-id="skills-section"]')
        .click();
      await expect(
        page.getByRole('button', { name: /Notes for/ }).first(),
      ).toBeVisible();
    },
  );

  test(
    'гость: тумблера и Add нет, лист только для чтения',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const share = readGuestShare();
      test.skip(!share?.dhToken, 'нет DH-ссылки: данные не засеяны');

      await prepare(context, { authenticated: false, language: 'en' });
      await openApp(page, `/share/${share!.dhToken}`);

      await expect(page.getByTestId('shared-read-only-banner')).toBeVisible();
      const sheet = page.getByTestId('shared-sheet');
      await expect(sheet).toBeVisible();

      // Гостю правка недоступна: тумблера, карандашей и Add-кнопок нет.
      await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
      await expect(page.locator('[data-testid="edit-button"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="save-button"]')).toHaveCount(0);
      await expect(page.getByTestId('add-melee-weapon')).toHaveCount(0);
      await expect(page.getByTestId('add-ranged-weapon')).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Add condition' }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Add Basic', exact: true }),
      ).toHaveCount(0);
      await expect(sheet.locator('input:visible')).toHaveCount(0);

      // Гостю шаги счётчиков не показываем: в readOnly остаётся значение.
      await expect(sheet.getByTestId('wounds-points-value')).toBeVisible();
      await expect(
        sheet.locator('[data-testid="wounds-points-decrease"]'),
      ).toHaveCount(0);
      await expect(
        sheet.locator('[data-testid="insanity-points-decrease"]'),
      ).toHaveCount(0);
    },
  );
});
