import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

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

/**
 * Зазор между сокращённой подписью «Ум.» и следующей колонкой «+10» в шапке
 * таблицы навыков: текст должен читаться раздельно, а полное «Умелый» —
 * оставаться в подсказке и доступном имени.
 */
async function skillHeaderGap(page: Page) {
  return page.evaluate(() => {
    const headers = [
      ...document.querySelectorAll('#skills-section table thead th'),
    ];
    const skilled = headers.find(
      (header) => (header.textContent ?? '').trim() === 'Ум.',
    );
    const plus10 = skilled?.nextElementSibling ?? null;
    if (!skilled || !plus10) return null;
    const textRect = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    const left = textRect(skilled);
    const right = textRect(plus10);
    return {
      gap: right.left - left.right,
      short: (skilled.textContent ?? '').trim(),
      plus: (plus10.textContent ?? '').trim(),
      title: skilled.getAttribute('title'),
      ariaLabel: skilled.getAttribute('aria-label'),
    };
  });
}

/** Заголовки локаций попаданий — полные, с title и без многоточия. */
async function expectArmorHeadersReadable(page: Page, expected: string[]) {
  const headers = page.locator('[data-testid="armor-display"] h4');
  await expect(headers).toHaveCount(expected.length);
  const items = await headers.evaluateAll((nodes) =>
    nodes.map((node) => ({
      text: (node.textContent ?? '').trim(),
      title: node.getAttribute('title'),
      clipped: node.scrollWidth > node.clientWidth + 1,
      ellipsis: getComputedStyle(node).textOverflow === 'ellipsis',
    })),
  );
  expect(
    items.filter((item) => item.clipped || item.ellipsis),
    'заголовки локаций не обрезаны',
  ).toEqual([]);
  expect(
    items.map((item) => item.text),
    'полные названия частей тела',
  ).toEqual(expected);
  for (const item of items) {
    expect(item.title, `${item.text}: подсказка`).toBe(item.text);
  }
}

/** Текст значения виден в поле целиком (меряем текущим шрифтом поля). */
async function expectInputFitsText(input: Locator, label: string) {
  await expect(input, `${label}: поле`).toBeVisible();
  const result = await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    const style = getComputedStyle(field);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const padding =
      Number.parseFloat(style.paddingLeft) +
      Number.parseFloat(style.paddingRight);
    return {
      text: field.value,
      width: context.measureText(field.value).width,
      available: field.clientWidth - padding,
    };
  });
  expect(result, `${label}: геометрия поля`).not.toBeNull();
  expect(result!.text, `${label}: значение`).not.toBe('');
  expect(result!.available, `${label}: ширина поля`).toBeGreaterThan(0);
  expect(
    result!.available,
    `${label}: текст виден целиком`,
  ).toBeGreaterThanOrEqual(result!.width);
}

/** Селект вмещает любую подпись характеристики (с запасом на стрелку). */
async function expectSelectFitsCharacteristics(select: Locator, label: string) {
  await expect(select, `${label}: селект`).toBeVisible();
  const result = await select.evaluate((element) => {
    const field = element as HTMLSelectElement;
    const style = getComputedStyle(field);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const padding =
      Number.parseFloat(style.paddingLeft) +
      Number.parseFloat(style.paddingRight);
    const labels = Array.from(field.options)
      .map((option) => option.textContent ?? '')
      .filter((text) => text.trim() !== '' && text !== '—');
    return {
      width: Math.max(...labels.map((text) => context.measureText(text).width)),
      available: field.clientWidth - padding - 20,
      labels,
    };
  });
  expect(result, `${label}: геометрия селекта`).not.toBeNull();
  expect(result!.labels.length, `${label}: варианты`).toBeGreaterThan(1);
  expect(
    result!.available,
    `${label}: подпись характеристики видна`,
  ).toBeGreaterThanOrEqual(result!.width);
}

/** Телефонная карточка навыка: имя на всю строку, контролы ниже. */
async function expectSkillCardRow(row: Locator, label: string) {
  const name = row.locator('input').first();
  const select = row.locator('select').first();
  const checkbox = row.getByRole('checkbox').first();
  await expect(name, `${label}: имя`).toBeVisible();
  await expect(select, `${label}: характеристика`).toBeVisible();
  await expect(checkbox, `${label}: тренировка`).toBeVisible();

  const nameBox = await name.boundingBox();
  const selectBox = await select.boundingBox();
  const checkboxBox = await checkbox.boundingBox();
  expect(nameBox, `${label}: поле имени`).not.toBeNull();
  expect(selectBox, `${label}: селект`).not.toBeNull();
  expect(checkboxBox, `${label}: чекбокс`).not.toBeNull();

  expect(nameBox!.width, `${label}: ширина имени`).toBeGreaterThanOrEqual(120);
  expect(
    nameBox!.y + nameBox!.height,
    `${label}: имя на строке выше селекта`,
  ).toBeLessThanOrEqual(selectBox!.y + 0.5);
  expect(
    selectBox!.x + selectBox!.width,
    `${label}: селект левее чекбокса`,
  ).toBeLessThanOrEqual(checkboxBox!.x + 0.5);

  await expectInputFitsText(name, `${label}: имя`);
  await expectSelectFitsCharacteristics(select, `${label}: селект`);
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

      await expectArmorHeadersReadable(page, [
        'Голова',
        'Левая рука',
        'Тело',
        'Правая рука',
        'Левая нога',
        'Правая нога',
      ]);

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

      const viewHeader = await skillHeaderGap(page);
      expect(viewHeader, 'шапка навыков (ru)').not.toBeNull();
      expect(viewHeader!.short).toBe('Ум.');
      expect(viewHeader!.plus).toBe('+10');
      expect(viewHeader!.title, 'полное название в подсказке').toBe('Умелый');
      expect(viewHeader!.ariaLabel, 'скринридер слышит полное').toBe('Умелый');
      expect(
        viewHeader!.gap,
        'зазор между «Ум.» и «+10»',
      ).toBeGreaterThanOrEqual(8);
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

      // RU-подписи характеристик («Вос.», «Общ.», «Лов.», «Инт.») должны
      // помещаться в селекте строки и в add-row без обрезки.
      const rowCharacteristic = skills
        .getByLabel('Характеристика', { exact: true })
        .first();
      const addCharacteristic = skills
        .getByLabel('Характеристика', { exact: true })
        .last();
      await expectSelectFitsCharacteristics(
        rowCharacteristic,
        'правка навыков: селект строки (ru)',
      );
      await expectSelectFitsCharacteristics(
        addCharacteristic,
        'правка навыков: селект добавления (ru)',
      );
      const [rowCharacteristicBox, addCharacteristicBox] = await Promise.all([
        rowCharacteristic.boundingBox(),
        addCharacteristic.boundingBox(),
      ]);
      expect(
        Math.round(rowCharacteristicBox!.width),
        'селект строки выровнен с add-row',
      ).toBe(Math.round(addCharacteristicBox!.width));
      await screenshotElement(skills, 'sheet-dh-edit-skills-ru.png');

      const editHeader = await skillHeaderGap(page);
      expect(editHeader, 'шапка навыков в правке (ru)').not.toBeNull();
      expect(editHeader!.short).toBe('Ум.');
      expect(editHeader!.plus).toBe('+10');
      expect(editHeader!.title, 'полное название в подсказке').toBe('Умелый');
      expect(
        editHeader!.gap,
        'зазор между «Ум.» и «+10» в правке',
      ).toBeGreaterThanOrEqual(8);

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

      await expect(
        skills.locator('#skills-section table'),
        'на телефоне нет сжатой таблицы навыков (ru)',
      ).toHaveCount(0);
      const rows = skills.locator('#skills-section [data-sortable-id]');
      await expect(rows).toHaveCount(6);
      for (const row of await rows.all()) {
        const skillName = await row.locator('input').first().inputValue();
        await expectSkillCardRow(row, `ru: ${skillName}`);
      }
      const rowCharacteristic = rows.first().locator('select').first();
      const addCharacteristic = skills.locator('#skills-section select').last();
      await expectSelectFitsCharacteristics(
        rowCharacteristic,
        'карточка навыка: селект (ru)',
      );
      await expectSelectFitsCharacteristics(
        addCharacteristic,
        'add-row: селект (ru)',
      );
      const [rowCharacteristicBox, addCharacteristicBox] = await Promise.all([
        rowCharacteristic.boundingBox(),
        addCharacteristic.boundingBox(),
      ]);
      expect(
        Math.round(rowCharacteristicBox!.width),
        'селект карточки выровнен с add-row (ru)',
      ).toBe(Math.round(addCharacteristicBox!.width));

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
