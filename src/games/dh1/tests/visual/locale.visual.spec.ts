import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  createCharacterViaApi,
  editModeToggle,
  expectInputValue,
  expectViewMode,
  fetchCharacters,
  gameCharacterId,
  leaveEditMode,
  openApp,
  openMobileSection,
  prepare,
  registerAccount,
  screenshotElement,
  screenshotPage,
  seededCharacterPayload,
  sheetPath,
  signInViaUI,
  startEditing,
} from '../../../../../tests/visual/helpers';

/**
 * Русская локаль — не полное зеркало EN, а выборка по матрице.
 *
 * EN-покрытие остаётся полным в sheets/editing. Здесь — только то, где
 * длинные русские строки реально ломают плотные сетки: верх листа, основные
 * секции чтения, несколько edit-секций и мобильные экраны. Остальные секции
 * остаются под функциональными проверками и EN-эталонами.
 */

/**
 * Временный лист на отдельном аккаунте в русской локали: копия фикстуры,
 * язык переключается кнопкой в шапке/рее, чтобы не трогать seeded-аккаунт.
 */
async function openFreshRuSheet(
  page: Page,
  context: BrowserContext,
): Promise<string> {
  const payload = await seededCharacterPayload('dh');
  await prepare(context, { authenticated: false, theme: 'light' });
  const account = await registerAccount(page, 'dh1-ru-dialog', 'DH1 RU');
  const id = await createCharacterViaApi(page, {
    ...payload,
    name: 'RU Dialog QA',
  });
  await signInViaUI(page, account);
  await openApp(page, sheetPath(id));
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(
    page.getByText('Характеристики', { exact: true }).first(),
  ).toBeVisible();
  return id;
}

test.describe('Dark Heresy — русская локаль', { tag: '@plugin:dh1' }, () => {
  test(
    'desktop: чтение ключевых секций',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Редактировать',
      );

      await expect(
        page.getByText('Снаряжение', { exact: true }).first(),
      ).toBeVisible();
      await expect(
        page.getByText('Характеристики', { exact: true }).first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-top-ru.png');

      for (const [name, selector] of [
        ['sheet-dh-info-ru.png', '#info-section'],
        ['sheet-dh-characteristics-ru.png', '#characteristics-card'],
        ['sheet-dh-skills-ru.png', '#skills-talents-panel'],
        ['sheet-dh-equipment-ru.png', '#equipment-section'],
        ['sheet-dh-inventory-ru.png', '#inventory-section'],
      ] as const) {
        await screenshotElement(
          page.locator(selector + ':visible').first(),
          name,
        );
      }
    },
  );

  test(
    'desktop: редактирование ключевых секций',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      // Один тумблер в шапке открывает правку всех секций.
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Готово',
      );

      const characteristics = page
        .locator('#characteristics-card:visible')
        .first();
      await expect(
        characteristics.locator('input[type="number"]').nth(5),
      ).toHaveValue('46');
      await screenshotElement(
        characteristics,
        'sheet-dh-edit-characteristics-ru.png',
      );

      const skills = page.locator('#skills-talents-panel:visible').first();
      await expectInputValue(skills, 'Awareness');
      await screenshotElement(skills, 'sheet-dh-edit-skills-ru.png');

      const equipment = page.locator('#equipment-section:visible').first();
      await expect(
        equipment.locator('input[type="number"]').first(),
      ).toHaveValue('4');
      await screenshotElement(equipment, 'sheet-dh-edit-equipment-ru.png');
    },
  );

  test(
    'mobile: чтение ключевых секций',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Редактировать',
      );
      await expect(
        page.getByText('Характеристики', { exact: true }).first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-mobile-info-ru.png');

      await openMobileSection(page, 'Навыки', 'skills-section');
      await screenshotPage(page, 'sheet-dh-mobile-skills-ru.png');

      await openMobileSection(page, 'Снаряжение', 'equipment-section');
      await screenshotPage(page, 'sheet-dh-mobile-equipment-ru.png');

      await openMobileSection(page, 'Инвентарь', 'inventory-section');
      await screenshotPage(page, 'sheet-dh-mobile-inventory-ru.png');
    },
  );

  test(
    'mobile: редактирование характеристик и навыков',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Готово',
      );

      const characteristics = page.getByTestId('characteristics-compact');
      await expect(
        characteristics.locator('input[type="number"]').nth(0),
      ).toHaveValue('34');
      await screenshotPage(page, 'sheet-dh-mobile-edit-characteristics-ru.png');

      await openMobileSection(page, 'Навыки', 'skills-section');
      const skills = page.locator('#skills-talents-content:visible').first();
      await expectInputValue(skills, 'Awareness');
      await screenshotPage(page, 'sheet-dh-mobile-edit-skills-ru.png');
    },
  );

  test(
    'mobile: диалог выхода «Сохранить / Не сохранять / Остаться» (ru)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      const id = await openFreshRuSheet(page, context);
      await expectViewMode(page);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Редактировать');

      await startEditing(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Готово');
      await openMobileSection(page, 'Опыт', 'progression-section');
      const progression = page.locator('#progression-section:visible').first();
      const spent = progression.locator('#total-exp-edit');
      await expect(spent).toHaveValue('2200');

      const puts: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          request.url().includes(`/api/characters/${id}`)
        ) {
          puts.push(request.postData() ?? '');
        }
      });

      // «Остаться»: заполнить поле и сразу нажать «Готово» — решение за
      // диалогом, а не за blur (тумблер в рее не размывает поле).
      await spent.fill('2300');
      await toggle.click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Несохраненные изменения');
      await expect(
        dialog.getByRole('button', { name: 'Отмена', exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Отменить изменения', exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', {
          name: 'Сохранить и продолжить',
          exact: true,
        }),
      ).toBeVisible();
      await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(spent).toHaveValue('2300');

      // «Остаться» оставляет черновик: выходим с сохранением — 2300 на диске.
      await leaveEditMode(page, 'save');
      await expect
        .poll(
          async () =>
            (await fetchCharacters(page)).find(
              (character) => character.id === id,
            )?.totalExpSpent,
        )
        .toBe(2300);
      expect(puts.length, '«Сохранить» отправляет PUT').toBeGreaterThan(0);

      // «Не сохранять»: новое значение не уходит на сервер и откатывается.
      puts.length = 0;
      await startEditing(page);
      await openMobileSection(page, 'Опыт', 'progression-section');
      const spentDiscard = page
        .locator('#progression-section:visible')
        .first()
        .locator('#total-exp-edit');
      await spentDiscard.fill('2400');
      await leaveEditMode(page, 'discard');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(puts, '«Не сохранять» не отправляет PUT').toHaveLength(0);

      await openApp(page, sheetPath(id));
      await openMobileSection(page, 'Опыт', 'progression-section');
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('2300');

      // «Сохранить»: значение уходит PUT и переживает reload.
      await startEditing(page);
      const spentAgain = page
        .locator('#progression-section:visible')
        .first()
        .locator('#total-exp-edit');
      await spentAgain.fill('2500');
      await leaveEditMode(page, 'save');
      await expect
        .poll(
          async () =>
            (await fetchCharacters(page)).find(
              (character) => character.id === id,
            )?.totalExpSpent,
        )
        .toBe(2500);

      await openApp(page, sheetPath(id));
      await openMobileSection(page, 'Опыт', 'progression-section');
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('2500');
    },
  );
});
