import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  expectInputValue,
  expectNoBrokenWords,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectThemeFont,
  expectViewMode,
  gameCharacterId,
  openApp,
  openDialog,
  openMobileSection,
  prepare,
  screenshotElement,
  screenshotPage,
  servedUrl,
  sheetPath,
  startEditing,
  waitForScrollSettled,
} from '../../../../../tests/visual/helpers';

/**
 * Геометрия кнопки общего `Stepper`: внешняя зона нажатия (`hit` px) и
 * видимый квадрат 24×24 (`[data-stepper-visual]`) внутри неё.
 */
async function expectStepperGeometry(
  button: Locator,
  hit: number,
  label: string,
) {
  await expect(button, label).toBeVisible();
  const box = await button.boundingBox();
  expect(box, `${label}: геометрия`).not.toBeNull();
  expect(Math.round(box!.width), `${label}: ширина зоны нажатия`).toBe(hit);
  expect(Math.round(box!.height), `${label}: высота зоны нажатия`).toBe(hit);

  const visual = button.locator('[data-stepper-visual]');
  await expect(visual, `${label}: видимый квадрат`).toHaveCount(1);
  const visualBox = await visual.boundingBox();
  expect(visualBox, `${label}: геометрия квадрата`).not.toBeNull();
  expect(Math.round(visualBox!.width), `${label}: ширина квадрата`).toBe(24);
  expect(Math.round(visualBox!.height), `${label}: высота квадрата`).toBe(24);
  expect(
    visualBox!.x,
    `${label}: квадрат внутри зоны слева`,
  ).toBeGreaterThanOrEqual(box!.x - 0.5);
  expect(
    visualBox!.x + visualBox!.width,
    `${label}: квадрат внутри зоны справа`,
  ).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
  expect(
    visualBox!.y,
    `${label}: квадрат внутри зоны сверху`,
  ).toBeGreaterThanOrEqual(box!.y - 0.5);
  expect(
    visualBox!.y + visualBox!.height,
    `${label}: квадрат внутри зоны снизу`,
  ).toBeLessThanOrEqual(box!.y + box!.height + 0.5);

  return { box: box!, visualBox: visualBox! };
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

  const textFit = await name.evaluate((element) => {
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
      width: context.measureText(field.value).width,
      available: field.clientWidth - padding,
    };
  });
  expect(textFit, `${label}: ширина имени`).not.toBeNull();
  expect(
    textFit!.available,
    `${label}: имя видно целиком`,
  ).toBeGreaterThanOrEqual(textFit!.width);

  await expectSelectFitsCharacteristics(select, `${label}: селект`);
}

/**
 * Лист Dark Heresy 2-й редакции — собственные эталоны.
 *
 * У редакции свой сегмент (`tests/visual.json#nameSegment: "dh2"`), свой
 * персонаж (`tests/fixtures/visual.ts`) и свои PNG, поэтому правка её
 * раскладки или темы (у 2e свой `ui.theme`) видна в диффе.
 */
test.describe('лист Dark Heresy 2e — чтение', { tag: '@plugin:dh2' }, () => {
  test(
    'desktop: верх, инфо, прогрессия, характеристики (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      await expect(
        page.getByRole('heading', { name: 'Interrogator Vane' }),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'лист DH2 (en)');
      await screenshotPage(page, 'sheet-dh2-top-en.png');

      await expectArmorHeadersReadable(page, [
        'Head',
        'Left Arm',
        'Body',
        'Right Arm',
        'Left Leg',
        'Right Leg',
      ]);

      await screenshotElement(
        page.locator('#info-section:visible').first(),
        'sheet-dh2-info-en.png',
      );
      await screenshotElement(
        page.locator('#progression-section:visible').first(),
        'sheet-dh2-progression-en.png',
      );
      // У 2e десять характеристик: Influence идёт десятой.
      const characteristics = page
        .locator('#characteristics-card:visible')
        .first();
      await screenshotElement(
        characteristics,
        'sheet-dh2-characteristics-en.png',
      );

      // У Влияния в 2e нет ступеней: вместо галочек — шаг «−/+».
      const influence = characteristics.getByTestId('stat-influence');
      await expect(influence.locator('[role="checkbox"]')).toHaveCount(0);
      await expect(influence.getByTestId('influence-decrease')).toBeVisible();
      await expect(influence.getByTestId('influence-increase')).toBeVisible();
      await expect(influence.getByTestId('influence-value')).toHaveText('35');
    },
  );

  test(
    'desktop: навыки, таланты, снаряжение, инвентарь (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      await screenshotElement(
        page.locator('#skills-talents-panel:visible').first(),
        'sheet-dh2-skills-en.png',
      );
      // Второй кадр — сама секция талантов: панель выше вьюпорта, и снимок
      // панели целиком повторял только навыки (TEST-10).
      const talentsSection = page.locator('#talents-section:visible').first();
      await expect(talentsSection).toBeVisible();
      await expect(talentsSection.getByText('Iron Jaw')).toBeVisible();
      await screenshotElement(talentsSection, 'sheet-dh2-talents-en.png');
      await screenshotElement(
        page.locator('#equipment-section:visible').first(),
        'sheet-dh2-equipment-en.png',
      );
      await screenshotElement(
        page.locator('#inventory-section:visible').first(),
        'sheet-dh2-inventory-en.png',
      );
    },
  );

  test(
    'desktop: русский лист (ru)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      await expectNoRawI18nKeys(page, 'лист DH2 (ru)');
      await screenshotPage(page, 'sheet-dh2-top-ru.png');

      // RU-подписи частей тела шире EN: в колонке 1440 они раньше резались
      // до «Правая р…»/«Правая н…».
      await expectArmorHeadersReadable(page, [
        'Голова',
        'Левая рука',
        'Тело',
        'Правая рука',
        'Левая нога',
        'Правая нога',
      ]);

      await screenshotElement(
        page.locator('#info-section:visible').first(),
        'sheet-dh2-info-ru.png',
      );

      const viewHeader = await skillHeaderGap(page);
      expect(viewHeader, 'шапка навыков (ru)').not.toBeNull();
      expect(viewHeader!.short).toBe('Ум.');
      expect(viewHeader!.plus).toBe('+10');
      expect(viewHeader!.title, 'полное название в подсказке').toBe('Умелый');
      expect(
        viewHeader!.gap,
        'зазор между «Ум.» и «+10»',
      ).toBeGreaterThanOrEqual(8);
    },
  );

  test(
    'mobile: секции компактного сайдбара (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      // В компактной полосе у Влияния тоже шаг «−/+», без галочек.
      const compactInfluence = page
        .getByTestId('characteristics-compact')
        .getByTestId('stat-influence');
      await expect(compactInfluence.locator('[role="checkbox"]')).toHaveCount(
        0,
      );
      await expect(
        compactInfluence.getByTestId('influence-increase'),
      ).toBeVisible();

      await screenshotPage(page, 'sheet-dh2-mobile-info-en.png');

      await openMobileSection(page, 'Experience', 'progression-section');
      await screenshotPage(page, 'sheet-dh2-mobile-progression-en.png');

      await openMobileSection(page, 'Skills', 'skills-section');
      await screenshotPage(page, 'sheet-dh2-mobile-skills-en.png');

      await openMobileSection(page, 'Talents & Traits', 'talents-section');
      await screenshotPage(page, 'sheet-dh2-mobile-talents-en.png');

      await openMobileSection(page, 'Equipment', 'equipment-section');
      await expect(
        page.locator('#equipment-section:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh2-mobile-equipment-en.png');

      await openMobileSection(page, 'Inventory', 'inventory-section');
      await expect(
        page.locator('#inventory-section:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh2-mobile-inventory-en.png');
    },
  );
});

test.describe(
  'лист Dark Heresy 2e — редактирование',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'desktop: инфо, прогрессия, характеристики, навыки (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await page.setViewportSize({ width: 1920, height: 1600 });
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));

        await expectViewMode(page);
        // Один тумблер в шапке открывает правку всех секций сразу.
        await startEditing(page);
        const info = page.locator('#info-section:visible').first();
        await expectInputValue(info, 'Interrogator Vane');
        await screenshotElement(info, 'sheet-dh2-edit-info-en.png');

        const progression = page
          .locator('#progression-section:visible')
          .first();
        await screenshotElement(
          progression,
          'sheet-dh2-edit-progression-en.png',
        );

        const characteristics = page
          .locator('#characteristics-card:visible')
          .first();
        await expect(
          characteristics.locator('input[type="number"]'),
        ).toHaveCount(10);
        await screenshotElement(
          characteristics,
          'sheet-dh2-edit-characteristics-en.png',
        );

        // В правке Влияние вписывается числом, ступеней по-прежнему нет.
        const influence = characteristics.getByTestId('stat-influence');
        await expect(influence.locator('[role="checkbox"]')).toHaveCount(0);
        await expect(influence.getByTestId('influence-input')).toBeVisible();
        await expect(influence.getByTestId('influence-increase')).toBeVisible();

        const skills = page.locator('#skills-talents-panel:visible').first();
        const rowCharacteristic = skills
          .getByLabel('Characteristic', { exact: true })
          .first();
        const addCharacteristic = skills
          .getByLabel('Characteristic', { exact: true })
          .last();
        await expectSelectFitsCharacteristics(
          rowCharacteristic,
          'правка навыков: селект строки',
        );
        await expectSelectFitsCharacteristics(
          addCharacteristic,
          'правка навыков: селект добавления',
        );
        const [rowCharacteristicBox, addCharacteristicBox] = await Promise.all([
          rowCharacteristic.boundingBox(),
          addCharacteristic.boundingBox(),
        ]);
        expect(
          Math.round(rowCharacteristicBox!.width),
          'селект строки выровнен с add-row',
        ).toBe(Math.round(addCharacteristicBox!.width));
        await screenshotElement(skills, 'sheet-dh2-edit-skills-en.png');
      },
    );

    test(
      'desktop: русское редактирование характеристик и навыков (ru)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await page.setViewportSize({ width: 1920, height: 1600 });
        await prepare(context, { language: 'ru' });
        await openApp(page, sheetPath(gameCharacterId('dh2')));

        await expectViewMode(page);
        await startEditing(page);
        const characteristics = page
          .locator('#characteristics-card:visible')
          .first();
        await screenshotElement(
          characteristics,
          'sheet-dh2-edit-characteristics-ru.png',
        );

        const skills = page.locator('#skills-talents-panel:visible').first();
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
          'селект строки выровнен с add-row (ru)',
        ).toBe(Math.round(addCharacteristicBox!.width));
        await screenshotElement(skills, 'sheet-dh2-edit-skills-ru.png');

        const editHeader = await skillHeaderGap(page);
        expect(editHeader, 'шапка навыков в правке (ru)').not.toBeNull();
        expect(editHeader!.short).toBe('Ум.');
        expect(editHeader!.plus).toBe('+10');
        expect(editHeader!.title, 'полное название в подсказке').toBe('Умелый');
        expect(
          editHeader!.gap,
          'зазор между «Ум.» и «+10» в правке',
        ).toBeGreaterThanOrEqual(8);
      },
    );

    test(
      'mobile: характеристики и навыки (en)',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));

        await expectViewMode(page);
        await startEditing(page);

        // Поля значений в правке на телефоне — 40 px по обеим сторонам
        // (раньше 24–28 px): характеристики, счётчики и Влияние.
        const compactStats = page.getByTestId('characteristics-compact');
        const statInputs = compactStats.locator('input[type="number"]');
        // 10 характеристик/Влияние + 7 полей счётчиков.
        await expect(statInputs).toHaveCount(17);
        for (const input of await statInputs.all()) {
          const box = await input.boundingBox();
          expect(box, 'поле характеристики: геометрия').not.toBeNull();
          expect(
            box!.width,
            'поле характеристики: ширина',
          ).toBeGreaterThanOrEqual(40);
          expect(
            box!.height,
            'поле характеристики: высота',
          ).toBeGreaterThanOrEqual(40);
        }
        for (const label of [
          'Wounds: Current',
          'Wounds: Max',
          'Fate Points: Current',
          'Fate Points: Max',
          'Fatigue: Current',
          'Insanity',
          'Corruption',
        ]) {
          const input = page.getByLabel(label, { exact: true });
          await expect(input, `${label}: поле`).toBeVisible();
          const box = await input.boundingBox();
          expect(box, `${label}: геометрия`).not.toBeNull();
          expect(box!.width, `${label}: ширина`).toBeGreaterThanOrEqual(40);
          expect(box!.height, `${label}: высота`).toBeGreaterThanOrEqual(40);
        }

        await screenshotPage(
          page,
          'sheet-dh2-mobile-edit-characteristics-en.png',
        );

        await openMobileSection(page, 'Skills', 'skills-section');
        // На мобильном навыки и таланты — один блок `#skills-talents-content`.
        const skills = page.locator('#skills-talents-content:visible').first();
        await expect(skills.locator('input').first()).toBeVisible();

        // На `<sm` строка навыка — карточка: имя на всю строку, характеристика
        // и тренировки ниже; селект не сжимается до «—» под чекбоксом.
        await expect(
          skills.locator('#skills-section table'),
          'на телефоне нет сжатой таблицы навыков',
        ).toHaveCount(0);
        const rows = skills.locator('#skills-section [data-sortable-id]');
        await expect(rows).toHaveCount(7);
        for (const row of await rows.all()) {
          const skillName = await row.locator('input').first().inputValue();
          await expectSkillCardRow(row, skillName);
        }
        const rowCharacteristic = rows.first().locator('select').first();
        const addCharacteristic = skills
          .locator('#skills-section select')
          .last();
        await expectSelectFitsCharacteristics(
          rowCharacteristic,
          'карточка навыка: селект',
        );
        await expectSelectFitsCharacteristics(
          addCharacteristic,
          'add-row: селект',
        );
        const [rowCharacteristicBox, addCharacteristicBox] = await Promise.all([
          rowCharacteristic.boundingBox(),
          addCharacteristic.boundingBox(),
        ]);
        expect(
          Math.round(rowCharacteristicBox!.width),
          'селект карточки выровнен с add-row',
        ).toBe(Math.round(addCharacteristicBox!.width));

        // Чекбокс тренировки визуально 16 px, но кликабельная зона Label —
        // 40×40 (по ней же переключается чекбокс).
        const trainingLabels = skills.locator(
          '#skills-section label:has([role="checkbox"])',
        );
        await expect(trainingLabels).toHaveCount(28);
        for (const label of await trainingLabels.all()) {
          const box = await label.boundingBox();
          expect(box, 'чекбокс тренировки: геометрия').not.toBeNull();
          expect(
            box!.width,
            'чекбокс тренировки: ширина',
          ).toBeGreaterThanOrEqual(40);
          expect(
            box!.height,
            'чекбокс тренировки: высота',
          ).toBeGreaterThanOrEqual(40);
        }

        await screenshotPage(page, 'sheet-dh2-mobile-edit-skills-en.png');
      },
    );
  },
);

/**
 * Гость по ссылке: контекст отдаёт `readOnly`, поэтому тумблера правки и
 * Add-кнопок нет, а поля секций не редактируются. Ссылка выдаётся через API
 * владельцем временно, чтобы не зависеть от посеянных токенов.
 */
test.describe('лист Dark Heresy 2e — гость', { tag: '@plugin:dh2' }, () => {
  test(
    'desktop: гостевая ссылка только для чтения, без тумблера и Add',
    { tag: '@desktop' },
    async ({ page, context, browser }) => {
      await prepare(context);
      const id = gameCharacterId('dh2');
      const issued = await page.request.post(`/api/characters/${id}/share`, {
        data: { expiresInDays: 7 },
      });
      expect([200, 201], 'выдача гостевой ссылки').toContain(issued.status());
      const { token } = (await issued.json()) as { token: string };
      expect(token, 'токен гостевой ссылки').toBeTruthy();

      const guestContext = await browser.newContext({
        baseURL: new URL(servedUrl('/')).origin,
      });
      const guestPage = await guestContext.newPage();
      try {
        await guestPage.goto(`/share/${token}`);
        await expect(
          guestPage.getByTestId('shared-read-only-banner'),
        ).toBeVisible();
        const sheet = guestPage.getByTestId('shared-sheet');
        await expect(sheet).toBeVisible();

        await expect(guestPage.getByTestId('edit-mode-toggle')).toHaveCount(0);
        await expect(
          guestPage.locator('[data-testid="edit-button"]'),
        ).toHaveCount(0);
        await expect(
          guestPage.locator('[data-testid="save-button"]'),
        ).toHaveCount(0);
        await expect(guestPage.getByTestId('add-melee-weapon')).toHaveCount(0);
        await expect(guestPage.getByTestId('add-ranged-weapon')).toHaveCount(0);
        await expect(
          guestPage.getByRole('button', { name: 'Add condition' }),
        ).toHaveCount(0);
        await expect(
          guestPage.locator('#equipment-section input:visible'),
        ).toHaveCount(0);
        await expect(
          guestPage.locator('#info-section input:visible'),
        ).toHaveCount(0);
      } finally {
        await guestContext.close();
      }
    },
  );
});

/**
 * ─── LANDMARK: DH2 TABLET ─────────────────────────────────────────────────
 * Планшетная полоса 768–1299px — та, где у обеих редакций жили вёрстко-баги
 * (двухрядная шапка, «уезжание» меню). У 2e своя тема, поэтому её эталоны
 * должны быть отдельными: правка раскладки или токенов не должна проходить
 * незамеченной.
 */
test.describe('лист Dark Heresy 2e — планшет', { tag: '@plugin:dh2' }, () => {
  test(
    'tablet 1024x768: верх листа и компактный вид в одну колонку (en)',
    { tag: '@tablet' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      await expect(
        page.getByRole('heading', { name: 'Interrogator Vane' }),
      ).toBeVisible();
      // Шапка листа на планшете — одна строка (как и у host-эталона).
      const header = page.locator('header.app-header');
      expect(
        Math.round((await header.boundingBox())!.height),
        'шапка листа на планшете — одна строка',
      ).toBeLessThan(100);
      await expect(page.locator('#info-section:visible').first()).toBeVisible();
      await expectNoBrokenWords(
        page,
        '#info-section [class*="_metaGrid"]',
        'DH2 «Информация» на планшете 1024 (en)',
      );
      await screenshotPage(page, 'sheet-dh2-tablet-top-en.png');

      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true })
        .click();
      await expect(page.locator('.dh-sheet.is-compact')).toHaveCount(1);
      // Компакт на планшете — одна колонка без рейла: секции не прячутся,
      // закреплённой полосы нет, шрифт остаётся обычным.
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.getByTestId('characteristics-compact')).toHaveCount(0);
      const columns = await page
        .locator('.dh-sheet .sheet-info-grid')
        .evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );
      expect(columns, 'компактный вид на планшете — одна колонка').toBe(1);
      // Рейла, который открывал секцию, больше нет: подводим её сами.
      await page.evaluate(() => {
        const main = document.querySelector('main');
        const section = document.getElementById('inventory-section');
        if (!main || !section) return;
        const top =
          section.getBoundingClientRect().top -
          main.getBoundingClientRect().top +
          main.scrollTop;
        main.scrollTo({ top });
      });
      await waitForScrollSettled(page);
      await expect(page.locator('#inventory-section:visible')).toHaveCount(1);
      await screenshotPage(page, 'sheet-dh2-tablet-compact-en.png');
    },
  );
});

test.describe(
  'лист Dark Heresy 2e — планшет, портрет',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'tablet 820x1180: «Информация» (ru) — две колонки и целые слова',
      { tag: '@tablet' },
      async ({ page, context }) => {
        await page.setViewportSize({ width: 820, height: 1180 });
        await prepare(context, { language: 'ru' });
        await openApp(page, sheetPath(gameCharacterId('dh2')));

        const info = page.locator('#info-section:visible').first();
        await info.scrollIntoViewIfNeeded();
        await waitForScrollSettled(page);
        await expectNoBrokenWords(
          page,
          '#info-section [class*="_metaGrid"]',
          'DH2 «Информация» 820×1180 (ru)',
        );
        const columns = await info
          .locator('[class*="_metaGrid"]')
          .first()
          .evaluate(
            (element) =>
              getComputedStyle(element)
                .gridTemplateColumns.split(' ')
                .filter(Boolean).length,
          );
        expect(columns, 'узкая карточка «Информации» — две колонки').toBe(2);
        await screenshotElement(info, 'sheet-dh2-info-tablet-ru.png');
      },
    );
  },
);

test.describe('диалоги листа Dark Heresy 2e', { tag: '@plugin:dh2' }, () => {
  test(
    'desktop: заметки и домашние правила (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh2')));

      const notes = await openDialog(page, 'Notes', false);
      await screenshotElement(notes, 'dialog-dh2-notes-en.png');
      await page.keyboard.press('Escape');

      const rules = await openDialog(page, 'House Rules', false);
      await expect(
        rules.getByRole('heading', { name: 'House Rules' }),
      ).toBeVisible();
      await screenshotElement(rules, 'dialog-dh2-house-rules-en.png');
    },
  );
});

/**
 * Шрифт темы DH2: Cormorant SC в обеих локалях. Кириллица идёт из второго
 * подмножества (`unicode-range`), поэтому RU-проверка ждёт загрузку и его.
 */
test.describe(
  'лист Dark Heresy 2e — шрифт темы',
  { tag: '@plugin:dh2' },
  () => {
    test(
      'desktop: Cormorant SC в en и ru',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));
        await expectThemeFont(page, 'dhcormorantsc');

        await prepare(context, { language: 'ru' });
        await openApp(page, sheetPath(gameCharacterId('dh2')));
        const { cyrillicLoaded } = await expectThemeFont(page, 'dhcormorantsc');
        expect(cyrillicLoaded, 'кириллическое подмножество загружено').toBe(
          true,
        );
        await expectNoRawI18nKeys(page, 'лист Dark Heresy 2e: шрифт (ru)');
      },
    );

    test(
      'mobile: шрифт темы применяется',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh2')));
        await expectThemeFont(page, 'dhcormorantsc');
      },
    );
  },
);

test(
  'mobile: точки характеристик — зона нажатия 24x24',
  { tag: '@mobile' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh')));

    // Точка на вид остаётся 12 px, но бокс 24x24: проверяем не пиксели, а
    // Попадание по краю увеличенной зоны: 12 px точка должна ловить клик
    // в пределах 24x24, иначе на телефоне по ней нельзя попасть.
    const dot = page
      .locator('[data-testid="characteristics-compact"] [role="checkbox"]')
      .first();
    await expect(dot).toHaveAttribute('aria-checked', 'false');
    const box = await dot.boundingBox();
    expect(box, 'точка характеристик имеет размер').not.toBeNull();
    expect(box!.width, 'ширина зоны').toBeGreaterThanOrEqual(24);
    expect(box!.height, 'высота зоны').toBeGreaterThanOrEqual(24);

    // 10 px от центра — внутри зоны, но далеко за пределами видимых 12 px.
    await page.mouse.click(
      box!.x + box!.width / 2 + 10,
      box!.y + box!.height / 2,
    );
    await expect(dot).toHaveAttribute('aria-checked', 'true');
  },
);

/**
 * ─── LANDMARK: DH2 COUNTER TOUCH TARGETS ──────────────────────────────────
 * Счётчики «−/+» у Ранов, Судьбы, Усталости, Безумия, Порчи и Влияния —
 * общий `Stepper`: видимый квадрат 24×24, но зона нажатия на телефоне
 * 40×40. Проверяем обе величины, отсутствие выхода за карточку (её контент
 * обрезает overflow-hidden) и непересечение соседних кнопок: зона нажатия
 * не должна ломать раскладку 412.
 */
test(
  'mobile: тач-цели счётчиков ≥40 px и не выходят за карточки',
  { tag: '@mobile' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh2')));

    const boxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];

    const metricButtons = [
      page.getByRole('button', { name: 'Wounds: Decrease', exact: true }),
      page.getByRole('button', { name: 'Wounds: Increase', exact: true }),
      page.getByRole('button', { name: 'Fate Points: Decrease', exact: true }),
      page.getByRole('button', { name: 'Fate Points: Increase', exact: true }),
      page.getByRole('button', { name: 'Fatigue: Decrease', exact: true }),
      page.getByRole('button', { name: 'Fatigue: Increase', exact: true }),
      page.locator('[data-testid="insanity-points-decrease"]:visible'),
      page.locator('[data-testid="insanity-points-increase"]:visible'),
      page.locator('[data-testid="corruption-points-decrease"]:visible'),
      page.locator('[data-testid="corruption-points-increase"]:visible'),
    ];
    for (const button of metricButtons) {
      const { box } = await expectStepperGeometry(
        button,
        40,
        'счётчик (mobile)',
      );

      const metricBox = await button
        .locator(
          'xpath=ancestor::div[contains(@class,"flex h-full flex-col")][1]',
        )
        .boundingBox();
      expect(metricBox, 'карточка метрики').not.toBeNull();
      expect(
        box.x,
        'кнопка не выходит за карточку слева',
      ).toBeGreaterThanOrEqual(metricBox!.x - 0.5);
      expect(
        box.x + box.width,
        'кнопка не выходит за карточку справа',
      ).toBeLessThanOrEqual(metricBox!.x + metricBox!.width + 0.5);
      boxes.push(box);
    }

    // Влияние живёт в ячейке характеристик: «+» и «−» стоят друг под другом.
    const influenceCell = page
      .locator('[data-testid="stat-influence"]:visible')
      .first();
    const influenceBox = await influenceCell.boundingBox();
    expect(influenceBox, 'ячейка Влияния').not.toBeNull();
    for (const testId of ['influence-decrease', 'influence-increase']) {
      const { box } = await expectStepperGeometry(
        influenceCell.getByTestId(testId),
        40,
        testId,
      );
      expect(
        box.x,
        `${testId}: не выходит за ячейку слева`,
      ).toBeGreaterThanOrEqual(influenceBox!.x - 0.5);
      expect(
        box.x + box.width,
        `${testId}: не выходит за ячейку справа`,
      ).toBeLessThanOrEqual(influenceBox!.x + influenceBox!.width + 0.5);
      boxes.push(box);
    }

    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap, 'зоны нажатия счётчиков не перекрываются').toBe(false);
      }
    }

    // Иконки заметок у метрик — 40×40 на телефоне (раньше 24 px).
    const metricNotes = page
      .getByTestId('characteristics-compact')
      .locator('button[aria-label^="Notes for"]');
    await expect(metricNotes).toHaveCount(5);
    for (const note of await metricNotes.all()) {
      await expect(note).toBeVisible();
      const box = await note.boundingBox();
      expect(box, 'заметка метрики: геометрия').not.toBeNull();
      expect(box!.width, 'заметка метрики: ширина').toBeGreaterThanOrEqual(40);
      expect(box!.height, 'заметка метрики: высота').toBeGreaterThanOrEqual(40);
    }

    // Заметка в карточке характеристики: видимый квадрат 16 px, но зона
    // нажатия расширена псевдоэлементом до 32×32 — клик левее иконки
    // открывает поповер. У Влияния зона не расширяется: зона нажатия
    // стопки «+/−» 40 px начинается сразу под заголовком.
    const statNote = page.getByRole('button', {
      name: 'WS - Notes',
      exact: true,
    });
    const statNoteBox = await statNote.boundingBox();
    expect(statNoteBox, 'заметка характеристики: геометрия').not.toBeNull();
    expect(statNoteBox!.width, 'видимый квадрат заметки').toBeLessThan(32);
    await page.mouse.click(statNoteBox!.x - 8, statNoteBox!.y + 8);
    await expect(page.getByText('WS - Notes', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // В просмотре навыков row-заметка — тот же стандарт: на телефоне зона
    // 40×40 с иконкой 16 px, поэтому колонка заметок расширена.
    await openMobileSection(page, 'Skills', 'skills-section');
    const skillNotes = page.locator(
      '#skills-section button[aria-label^="Notes for"]:visible',
    );
    await expect(skillNotes.first()).toBeVisible();
    for (const note of await skillNotes.all()) {
      const box = await note.boundingBox();
      expect(box, 'заметка навыка: геометрия').not.toBeNull();
      expect(box!.width, 'заметка навыка: ширина').toBeGreaterThanOrEqual(40);
      expect(box!.height, 'заметка навыка: высота').toBeGreaterThanOrEqual(40);
    }
  },
);

/**
 * ─── LANDMARK: DH2 COUNTER DESKTOP GEOMETRY ────────────────────────────────
 * На десктопе у счётчиков нет прозрачной зоны: внешняя кнопка и видимый
 * квадрат совпадают (24×24). Проверяем Раны/Судьбу/Усталость в панели
 * навыков, Безумие/Порчу в панели снаряжения, Влияние в характеристиках и
 * пользовательские ресурсы: попадание в карточку и отсутствие пересечений.
 */
test(
  'desktop: счётчики — квадрат 24 px, зона 24 px, не выходят за карточки',
  { tag: '@desktop' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh2')));

    const boxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];
    const expectInside = (
      box: { x: number; y: number; width: number; height: number },
      container: { x: number; y: number; width: number; height: number },
      label: string,
    ) => {
      expect(
        box.x,
        `${label}: не выходит за карточку слева`,
      ).toBeGreaterThanOrEqual(container.x - 0.5);
      expect(
        box.x + box.width,
        `${label}: не выходит за карточку справа`,
      ).toBeLessThanOrEqual(container.x + container.width + 0.5);
    };

    for (const testId of [
      'wounds-points',
      'fate-points',
      'fatigue-points',
      'insanity-points',
      'corruption-points',
    ]) {
      for (const direction of ['decrease', 'increase']) {
        const button = page.locator(
          `[data-testid="${testId}-${direction}"]:visible`,
        );
        const { box } = await expectStepperGeometry(
          button,
          24,
          `${testId}-${direction}`,
        );
        const metricBox = await button
          .locator(
            'xpath=ancestor::div[contains(@class,"flex h-full flex-col")][1]',
          )
          .boundingBox();
        expect(metricBox, `${testId}: карточка метрики`).not.toBeNull();
        expectInside(box, metricBox!, `${testId}-${direction}`);
        boxes.push(box);
      }
    }

    // Влияние в характеристиках: те же 24×24 и попадание в ячейку.
    const influenceCell = page
      .locator('[data-testid="stat-influence"]:visible')
      .first();
    await expect(influenceCell).toBeVisible();
    const influenceBox = await influenceCell.boundingBox();
    expect(influenceBox, 'ячейка Влияния').not.toBeNull();
    for (const testId of ['influence-decrease', 'influence-increase']) {
      const { box } = await expectStepperGeometry(
        influenceCell.getByTestId(testId),
        24,
        testId,
      );
      expectInside(box, influenceBox!, testId);
      boxes.push(box);
    }

    // Пользовательские ресурсы: пара «−/+» на строку, значение с «/ max».
    const resources = page.getByTestId('custom-resources');
    await expect(resources).toBeVisible();
    const resourceButtons = resources.locator('[data-stepper] button');
    await expect(resourceButtons).toHaveCount(4);
    for (const button of await resourceButtons.all()) {
      const { box } = await expectStepperGeometry(
        button,
        24,
        'пользовательский ресурс',
      );
      const row = await button
        .locator('xpath=ancestor::*[@data-sortable-id][1]')
        .boundingBox();
      expect(row, 'строка ресурса').not.toBeNull();
      expectInside(box, row!, 'пользовательский ресурс');
      boxes.push(box);
    }

    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap, 'зоны нажатия счётчиков не перекрываются').toBe(false);
      }
    }

    await expectNoHorizontalOverflow(page);
  },
);

/**
 * ─── LANDMARK: DH2 TABLET COUNTER GEOMETRY ─────────────────────────────────
 * На планшете 1024 лист не телефонный: Влияние живёт в строчной карточке
 * характеристик, но шаг у него тот же общий — 24×24 без прозрачной зоны.
 * Заодно стережём, что выросшая пара «−/+» не разъезжает лист по горизонтали.
 */
test(
  'tablet 1024x768: Влияние — квадрат 24 px, зона 24 px, без переполнения',
  { tag: '@tablet' },
  async ({ page, context }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh2')));

    const cell = page.locator('[data-testid="stat-influence"]:visible').first();
    await expect(cell).toBeVisible();
    const cellBox = await cell.boundingBox();
    expect(cellBox, 'ячейка Влияния').not.toBeNull();

    const boxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];
    for (const testId of ['influence-decrease', 'influence-increase']) {
      const { box } = await expectStepperGeometry(
        cell.getByTestId(testId),
        24,
        testId,
      );
      expect(
        box.x,
        `${testId}: не выходит за ячейку слева`,
      ).toBeGreaterThanOrEqual(cellBox!.x - 0.5);
      expect(
        box.x + box.width,
        `${testId}: не выходит за ячейку справа`,
      ).toBeLessThanOrEqual(cellBox!.x + cellBox!.width + 0.5);
      boxes.push(box);
    }
    const [first, second] = boxes;
    const overlap =
      first.x < second.x + second.width &&
      second.x < first.x + first.width &&
      first.y < second.y + second.height &&
      second.y < first.y + first.height;
    expect(overlap, 'зоны нажатия Влияния не перекрываются').toBe(false);

    await expectNoHorizontalOverflow(page);
  },
);
