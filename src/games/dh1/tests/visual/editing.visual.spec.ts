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
import { PRIVACY_VERSION } from '../../../../lib/legal/privacy';
import { TERMS_VERSION } from '../../../../lib/legal/terms';

/**
 * Режим редактирования Dark Heresy 1-й редакции: поля открываются
 * ЗАПОЛНЕННЫМИ данными, creation-поля после создания только читаются,
 * состояния Безумия/Порчи добавляются и удаляются, свободный опыт считается.
 */

/** Лист по id из API (владелец — сессия страницы). */
async function readCharacter(page: Page, id: string) {
  return (await fetchCharacters(page)).find((character) => character.id === id);
}

/**
 * Временный лист на отдельном аккаунте: копия богатой фикстуры, чтобы
 * сценарии с реальной записью не меняли общий лист воркера и его эталоны.
 */
async function openFreshDhSheet(
  page: Page,
  context: BrowserContext,
  prefix: string,
): Promise<string> {
  const payload = await seededCharacterPayload('dh');
  await prepare(context, { authenticated: false, theme: 'light' });
  const account = await registerAccount(page, prefix, 'DH1 QA');
  const id = await createCharacterViaApi(page, {
    ...payload,
    name: `QA ${prefix}`,
  });
  await signInViaUI(page, account);
  await openApp(page, sheetPath(id));
  return id;
}

/**
 * Текст значения не должен обрезаться в поле: меряем его тем же шрифтом,
 * что у `input`, и сравниваем с доступной шириной за вычетом отступов.
 */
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

/**
 * Селект характеристики должен вмещать любую подпись: нативная стрелка
 * занимает ~20 px, поэтому её вычитаем из доступной ширины. Иначе «Per»/«Fe»
 * или «Вос.»/«Общ.» снова сжимаются до 1–2 символов.
 */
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

/**
 * Телефонная правка навыков: имя на отдельной строке на всю доступную
 * ширину, характеристика и тренировки ниже; селект не сжимается, а чекбокс
 * не наезжает на него.
 */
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

test.describe('редактирование Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test(
    'desktop: инфо, прогрессия, характеристики (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      // Лист открывается в просмотре; один тумблер включает правку всех секций.
      await expectViewMode(page);
      await startEditing(page);

      const info = page.locator('#info-section:visible').first();
      await expectInputValue(info, 'Lucius Varn');
      await screenshotElement(info, 'sheet-dh-edit-info-en.png');

      const progression = page.locator('#progression-section:visible').first();
      await screenshotElement(progression, 'sheet-dh-edit-progression-en.png');

      // Фикстура — dh1: девять характеристик, Influence отсутствует.
      // Переключателя редакций больше нет: редакция задаётся модулем.
      const characteristics = page
        .locator('#characteristics-card:visible')
        .first();
      const statInputs = characteristics.locator('input[type="number"]');
      await expect(statInputs).toHaveCount(9);
      await expect(statInputs.nth(0)).toHaveValue('34');
      await expect(statInputs.nth(5)).toHaveValue('46');
      await screenshotElement(
        characteristics,
        'sheet-dh-edit-characteristics-1st-en.png',
      );
    },
  );

  test(
    'desktop: навыки, снаряжение, инвентарь (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      // Один вход в правку открывает поля всех секций сразу.
      await startEditing(page);

      // Навыки: имена и тренировки открываются в виде полей ввода.
      const skills = page.locator('#skills-talents-panel:visible').first();
      // Правка переносит характеристику из суффикса названия в отдельное поле.
      await expectInputValue(skills, 'Awareness');
      await expectInputValue(skills, 'Scholastic Lore');
      const rowCharacteristic = skills
        .getByLabel('Characteristic', { exact: true })
        .first();
      const addCharacteristic = skills
        .getByLabel('Characteristic', { exact: true })
        .last();
      await expect(rowCharacteristic).toHaveValue('perception');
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
      await screenshotElement(skills, 'sheet-dh-edit-skills-en.png');

      // Снаряжение: броня и оружие с заполненными полями.
      const equipment = page.locator('#equipment-section:visible').first();
      await expect(
        equipment.locator('input[type="number"]').first(),
      ).toHaveValue('4');
      await screenshotElement(equipment, 'sheet-dh-edit-equipment-en.png');
      await expectInputValue(equipment, 'Mono-sword');
      // Второй кадр — нижняя часть секции, блок стрелкового оружия: снимок
      // всего `#equipment-section` повторял первый кадр и не показывал
      // Laspistol (TEST-10).
      const rangedWeapons = page
        .locator('#equipment-section [data-testid="ranged-weapons"]:visible')
        .first();
      await expect(rangedWeapons).toBeVisible();
      await expectInputValue(rangedWeapons, 'Laspistol');
      await screenshotElement(
        rangedWeapons,
        'sheet-dh-edit-equipment-weapons-en.png',
      );

      // Инвентарь: богатство и предметы.
      const inventory = page.locator('#inventory-section:visible').first();
      await expect(
        inventory.locator('input[type="number"]').first(),
      ).toHaveValue('240');
      await screenshotElement(inventory, 'sheet-dh-edit-inventory-en.png');
      await expectInputValue(inventory, 'Data-slate');
      // Второй кадр — карточка «Items» целиком, а не повтор всего инвентаря.
      const inventoryItems = inventory
        .locator('.bg-card')
        .filter({
          has: page.getByRole('heading', { name: 'Items', exact: true }),
        })
        .first();
      await expect(inventoryItems).toBeVisible();
      await expectInputValue(inventoryItems, 'Data-slate');
      await screenshotElement(
        inventoryItems,
        'sheet-dh-edit-inventory-items-en.png',
      );
    },
  );

  test(
    'mobile: характеристики, навыки (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      await startEditing(page);
      const characteristics = page.getByTestId('characteristics-compact');
      const statInput = characteristics.locator('input[type="number"]').nth(0);
      await expect(statInput).toHaveValue('34');

      // iOS увеличивает страницу на фокусе в поле меньше 16 px: значение
      // проверяем именно на фокусе, а не в покое — правило срабатывает там.
      await statInput.focus();
      const focusedFontSize = await statInput.evaluate(
        (element) => getComputedStyle(element).fontSize,
      );
      expect(Number.parseFloat(focusedFontSize)).toBeGreaterThanOrEqual(16);
      // Возвращаем покой: снимок фиксирует обычное состояние поля.
      await statInput.blur();

      // Поля значений в правке на телефоне — 40 px по обеим сторонам
      // (раньше 24–28 px): и характеристики, и счётчики.
      const compactInputs = characteristics.locator('input[type="number"]');
      // 9 характеристик + 7 полей счётчиков.
      await expect(compactInputs).toHaveCount(16);
      for (const input of await compactInputs.all()) {
        const box = await input.boundingBox();
        expect(box, 'поле значения: геометрия').not.toBeNull();
        expect(box!.width, 'поле значения: ширина').toBeGreaterThanOrEqual(40);
        expect(box!.height, 'поле значения: высота').toBeGreaterThanOrEqual(40);
      }
      const statInputBox = await statInput.boundingBox();
      expect(statInputBox, 'поле характеристики: геометрия').not.toBeNull();
      expect(
        statInputBox!.width,
        'поле характеристики: ширина',
      ).toBeGreaterThanOrEqual(40);
      expect(
        statInputBox!.height,
        'поле характеристики: высота',
      ).toBeGreaterThanOrEqual(40);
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

      await screenshotPage(page, 'sheet-dh-mobile-edit-characteristics-en.png');

      await openMobileSection(page, 'Skills', 'skills-section');
      const skills = page.locator('#skills-talents-content:visible').first();
      await expectInputValue(skills, 'Awareness');

      // На `<sm` таблица с фиксированными колонками не помещается: строка —
      // карточка, имя на всю строку, характеристика и тренировки ниже.
      await expect(
        skills.locator('#skills-section table'),
        'на телефоне нет сжатой таблицы навыков',
      ).toHaveCount(0);
      const rows = skills.locator('#skills-section [data-sortable-id]');
      await expect(rows).toHaveCount(6);
      for (const row of await rows.all()) {
        const skillName = await row.locator('input').first().inputValue();
        await expectSkillCardRow(row, skillName);
      }
      const rowCharacteristic = rows.first().locator('select').first();
      const addCharacteristic = skills.locator('#skills-section select').last();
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
      await expect(trainingLabels).toHaveCount(18);
      for (const label of await trainingLabels.all()) {
        const box = await label.boundingBox();
        expect(box, 'чекбокс тренировки: геометрия').not.toBeNull();
        expect(box!.width, 'чекбокс тренировки: ширина').toBeGreaterThanOrEqual(
          40,
        );
        expect(
          box!.height,
          'чекбокс тренировки: высота',
        ).toBeGreaterThanOrEqual(40);
      }

      await screenshotPage(page, 'sheet-dh-mobile-edit-skills-en.png');
    },
  );
});

/**
 * ─── LANDMARK: CREATION EDIT POLICY ────────────────────────────────────────
 * Двухуровневая политика: описательные поля редактируются всегда,
 * creation-поля — только пока пустые. Заполненный мир/роль/пророчество
 * read-only с замком «выбрано при создании». Производные не пересчитываются,
 * поэтому тест проверяет только сам факт записи поля.
 */
test.describe(
  'политика редактирования после создания',
  { tag: '@plugin:dh1' },
  () => {
    const LOCK_HINT =
      'Chosen at creation — recreate the character to change it.';
    const GENDER_LOCK_HINT =
      'Chosen — the gender is fixed after creation; recreate the character to change it.';

    test(
      'DH1: заданные creation-поля только читаются (en)',
      { tag: ['@desktop', '@plugin:dh1'] },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        await expectViewMode(page);
        await startEditing(page);
        const info = page.locator('#info-section:visible').first();

        // Фикстура задаёт homeWorld, worldVariant, careerPath и пол: эти
        // четыре поля после создания только читаются. Пророчество — текст,
        // его владелец правит в листе.
        await expect(info.getByTestId('creation-lock')).toHaveCount(4);
        // Подсказки локализованы и доступны скринридеру: у пола своя формулировка
        // (он запирается не только «при создании»), у остальных — общая.
        const hints = await info
          .getByTestId('creation-lock')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('aria-label')),
          );
        expect(hints).toContain(LOCK_HINT);
        expect(hints).toContain(GENDER_LOCK_HINT);
        expect(
          hints.every(
            (hint) => hint === LOCK_HINT || hint === GENDER_LOCK_HINT,
          ),
        ).toBe(true);
        await expect(info.getByText('Imperial World')).toBeVisible();
        await expect(info.getByText('Shrine World')).toBeVisible();
        // Выбора нет даже в режиме правки: смена мира — только пересозданием.
        await expect(info.getByRole('combobox')).toHaveCount(0);
      },
    );
  },
);

/**
 * ─── LANDMARK: CONDITIONS CRUD ─────────────────────────────────────────────
 * Список состояний: добавление только в режиме правки, запись через
 * `updateCharacter`, просмотр — в режиме чтения. Исходные текстовые поля
 * (mutations/disorders/defilements) в UI больше не дублируются.
 */
test.describe('состояния Безумия/Порчи', { tag: '@plugin:dh1' }, () => {
  test(
    'DH1: добавить, сохранить и удалить состояние (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));

      await expectViewMode(page);
      const info = page.locator('#info-section:visible').first();
      // Add виден в просмотре и включает единую правку листа.
      await expect(
        info.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();
      await info.getByRole('button', { name: 'Add condition' }).click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(info.getByTestId('condition-entry')).toHaveCount(1);

      const entry = info.getByTestId('condition-entry').last();
      // Поля подписаны aria-label — их же проверяем как доступные имена.
      // Берём именно текстовое поле: у ручки перетаскивания в той же строке
      // тоже есть подпись «Name», и `getByLabel` находил две цели.
      await entry
        .getByRole('textbox', { name: 'Name' })
        .fill('Проверка состояния');
      // Ручка перетаскивания названа действием, а не именем поля: раньше её
      // доступное имя совпадало с подписью соседнего текстового поля.
      await expect(entry.getByTestId('reorder-handle')).toHaveAttribute(
        'aria-label',
        /^Reorder /,
      );
      await entry.getByLabel('Severity').fill('2');
      await entry.getByLabel('Notes').fill('Заметка');

      // blur последнего поля досылает черновик; ждём PUT, в котором уже есть
      // и название, и заметка.
      const saved = page.waitForResponse((response) => {
        if (!response.url().includes(`/api/characters/${id}`)) return false;
        if (response.request().method() !== 'PUT') return false;
        const body = response.request().postData() ?? '';
        return body.includes('Проверка состояния') && body.includes('Заметка');
      });
      await entry.getByLabel('Notes').blur();
      await saved;

      await leaveEditMode(page, 'save');
      await openApp(page, sheetPath(id));

      const reloaded = page.locator('#info-section:visible').first();
      await expect(reloaded.getByText('Проверка состояния')).toBeVisible();
      await expect(reloaded.getByText('Disorder')).toBeVisible();

      await startEditing(page);
      const stored = reloaded.getByTestId('condition-entry').last();
      const removed = page.waitForResponse((response) => {
        if (!response.url().includes(`/api/characters/${id}`)) return false;
        if (response.request().method() !== 'PUT') return false;
        return !(response.request().postData() ?? '').includes(
          'Проверка состояния',
        );
      });
      await stored.getByRole('button', { name: 'Remove condition' }).click();
      await leaveEditMode(page, 'save');
      await removed;

      await openApp(page, sheetPath(id));
      await expect(
        page
          .locator('#info-section:visible')
          .first()
          .getByText('Проверка состояния'),
      ).toHaveCount(0);
    },
  );
});

/**
 * ─── LANDMARK: EXPERIENCE BLOCK ────────────────────────────────────────────
 * «Свободный опыт» — вычисляемое число: при перерасходе оно отрицательное и
 * должно быть красным. В dh1 «Текущий» и «Потрачено» вне Edit — текст,
 * править их можно только из input в режиме правки.
 *
 * Эталоны здесь не снимаем: состояние проверяется ассертами на
 * временном аккаунте, чтобы не раздувать матрицу PNG.
 */
test.describe('блок опыта', { tag: '@plugin:dh1' }, () => {
  async function createAccountSheet(
    page: Page,
    systemId: 'dh1' | 'dh2',
    values: { experience: number; totalExpSpent: number },
  ): Promise<string> {
    const username = `xp-${systemId}-${Date.now()}`;
    const password = 'xp-password-1';
    const registered = await page.request.post('/api/auth/register', {
      data: {
        username,
        password,
        displayName: `XP ${systemId}`,
        recoveryPhrase: 'amber cobalt lantern silver ember frost',
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      },
    });
    expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

    const created = await page.request.post('/api/characters', {
      data: { systemId, name: `XP ${systemId}`, ...values },
    });
    expect([200, 201], 'создание листа').toContain(created.status());
    const { id } = (await created.json()) as { id: string };

    await signInViaUI(page, { username, password });
    return id;
  }

  test(
    'DH1: отрицательный свободный опыт красный, поля опыта только в Edit (en)',
    { tag: '@desktop' },
    async ({ page }) => {
      const id = await createAccountSheet(page, 'dh1', {
        experience: 100,
        totalExpSpent: 250,
      });
      await openApp(page, sheetPath(id));

      const progression = page.locator('#progression-section:visible').first();
      const available = progression.getByTestId('available-exp');
      await expect(available).toHaveText('-150');
      await expect(available).toHaveClass(/text-destructive-soft-foreground/);

      // Вне Edit оба поля — текст, полей ввода опыта нет.
      await expect(progression.getByTestId('current-exp-value')).toHaveText(
        '100',
      );
      await expect(progression.getByTestId('total-exp-spent-value')).toHaveText(
        '250',
      );
      await expect(progression.locator('#current-exp-edit')).toHaveCount(0);
      await expect(progression.locator('#total-exp-edit')).toHaveCount(0);

      await expectViewMode(page);
      await startEditing(page);
      const current = progression.locator('#current-exp-edit');
      const spent = progression.locator('#total-exp-edit');
      await expect(current).toHaveValue('100');
      await expect(spent).toHaveValue('250');

      // Перерасход закрыт: 100 − 40 = 60, цвет снова обычный.
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT',
      );
      await spent.fill('40');
      await spent.blur();
      await saved;
      await expect(available).toHaveText('60');
      await expect(available).toHaveClass(/text-primary/);

      await leaveEditMode(page, 'save');
      await page.reload();
      const reloaded = page.locator('#progression-section:visible').first();
      await expect(reloaded.getByTestId('available-exp')).toHaveText('60');
      await expect(reloaded.getByTestId('current-exp-value')).toHaveText('100');
      await expect(reloaded.getByTestId('total-exp-spent-value')).toHaveText(
        '40',
      );
      await expect(reloaded.locator('#current-exp-edit')).toHaveCount(0);
    },
  );
});

/**
 * ─── LANDMARK: WEAPON CARD REGRESSIONS ─────────────────────────────────────
 * Два бага карточек оружия, воспроизведённые до правки: переключение
 * «Экипировано» в просмотре откатывалось при сохранении правки другого
 * оружия (снимок editableEquipment устаревал), а «Бронепробитие» пропадало
 * из карточки неэкипированного стрелкового оружия. Сценарии ниже — без
 * эталонов: проверяют поведение и сохранённые данные.
 */
test.describe(
  'карточки оружия: экипировка и бронепробитие',
  { tag: '@plugin:dh1' },
  () => {
    const password = 'weapon-password-1';

    async function createSheet(
      page: Page,
      equipment: Record<string, unknown>,
    ): Promise<string> {
      const username = `weapon-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const registered = await page.request.post('/api/auth/register', {
        data: {
          username,
          password,
          displayName: 'Weapon QA',
          recoveryPhrase: 'amber cobalt lantern silver ember frost',
          consent: true,
          privacyVersion: PRIVACY_VERSION,
          termsVersion: TERMS_VERSION,
        },
      });
      expect([200, 201], 'регистрация аккаунта').toContain(registered.status());

      const created = await page.request.post('/api/characters', {
        data: { systemId: 'dh1', name: 'Weapon QA' },
      });
      expect([200, 201], 'создание dh1-листа').toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      const updated = await page.request.put(`/api/characters/${id}`, {
        headers: { 'If-Match': '*' },
        data: { equipment },
      });
      expect(updated.status(), 'запись оружия').toBe(200);

      await signInViaUI(page, { username, password });
      await openApp(page, sheetPath(id));
      return id;
    }

    function displayCard(page: Page, name: string): Locator {
      return page
        .getByText(name, { exact: true })
        .first()
        .locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    }

    function editCard(page: Page, name: string): Locator {
      return page
        .locator(`#equipment-section input[value="${name}"]`)
        .first()
        .locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    }

    async function savedWeapons(page: Page, id: string) {
      const response = await page.request.get('/api/characters');
      const list = (await response.json()) as Array<{
        id: string;
        equipment: {
          weapons: {
            melee: Array<{
              name: string;
              equipped?: boolean;
              penetration?: string;
            }>;
            ranged: Array<{
              name: string;
              equipped?: boolean;
              penetration?: string;
            }>;
          };
        };
      }>;
      return list.find((character) => character.id === id)?.equipment.weapons;
    }

    test(
      'переключение «Экипировано» не откатывает соседнее оружие',
      { tag: '@desktop' },
      async ({ page }) => {
        const id = await createSheet(page, {
          armor: {
            Head: null,
            'Right arm': null,
            Body: null,
            'Left arm': null,
            'Right leg': null,
            'Left leg': null,
          },
          weapons: {
            melee: [
              {
                id: 'melee-a',
                name: 'Blade A',
                type: 'Blade',
                range: 'Melee',
                penetration: '2',
                damage: '1d10+3',
                traits: '',
                equipped: true,
              },
              {
                id: 'melee-b',
                name: 'Blade B',
                type: 'Blade',
                range: 'Melee',
                penetration: '4',
                damage: '1d10+2',
                traits: '',
                equipped: false,
              },
            ],
            ranged: [],
          },
        });

        const equipment = page.locator('#equipment-section:visible').first();
        await expect(
          displayCard(page, 'Blade A').getByRole('checkbox'),
        ).toBeChecked();

        // Включаем B в режиме просмотра.
        await equipment
          .getByText(/Not equipped \(1\)/)
          .first()
          .click();
        (await displayCard(page, 'Blade B')).getByRole('checkbox').click();
        await expect(
          displayCard(page, 'Blade B').getByRole('checkbox'),
        ).toBeChecked();
        await expect(
          displayCard(page, 'Blade A').getByRole('checkbox'),
        ).toBeChecked();
        // Ждём, пока быстрая правка B дойдёт до сервера: иначе её PUT мог бы
        // прийти после сохранения правки и вернуть старый флаг A.
        await expect
          .poll(
            async () => (await savedWeapons(page, id))?.melee?.[1]?.equipped,
          )
          .toBe(true);

        // Вход в правку не должен показать устаревший снимок.
        await startEditing(page);
        await expect(
          editCard(page, 'Blade B').getByRole('checkbox'),
        ).toBeChecked();

        // Выключаем A и сохраняем: правка B обязана уцелеть.
        (await editCard(page, 'Blade A')).getByRole('checkbox').click();
        await expect(
          editCard(page, 'Blade A').getByRole('checkbox'),
        ).not.toBeChecked();
        await expect(
          editCard(page, 'Blade B').getByRole('checkbox'),
        ).toBeChecked();
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () => (await savedWeapons(page, id))?.melee, {
            message: 'флаги экипировки после сохранения',
          })
          .toEqual([
            expect.objectContaining({ name: 'Blade A', equipped: false }),
            expect.objectContaining({ name: 'Blade B', equipped: true }),
          ]);
      },
    );

    test(
      '«Бронепробитие» остаётся у неэкипированного стрелкового оружия',
      { tag: '@desktop' },
      async ({ page }) => {
        const id = await createSheet(page, {
          armor: {
            Head: null,
            'Right arm': null,
            Body: null,
            'Left arm': null,
            'Right leg': null,
            'Left leg': null,
          },
          weapons: {
            melee: [],
            ranged: [
              {
                id: 'ranged-a',
                name: 'Gun A',
                type: 'Las',
                range: '30 m',
                rof: 'S/2/-',
                damage: '1d10+2',
                clip: 14,
                clipSize: 30,
                reload: 'Full',
                traits: '',
                equipped: true,
                penetration: '1',
              },
              {
                id: 'ranged-b',
                name: 'Gun B',
                type: 'Solid',
                range: '20 m',
                rof: 'S/-/-',
                damage: '1d10+4',
                clip: 8,
                clipSize: 8,
                reload: 'Full',
                traits: '',
                equipped: false,
                penetration: '3',
              },
            ],
          },
        });

        const equipment = page.locator('#equipment-section:visible').first();
        await expect(displayCard(page, 'Gun A')).toContainText(
          'Penetration: 1',
        );

        // Снимаем экипировку: карточка в «Не экипировано» должна сохранить Pen.
        (await displayCard(page, 'Gun A')).getByRole('checkbox').click();
        await equipment
          .getByText(/Not equipped \(2\)/)
          .first()
          .click();
        await expect(displayCard(page, 'Gun A')).toContainText(
          'Penetration: 1',
        );

        // В правке поле тоже на месте; сохранение экипировки B не теряет
        // бронепробитие ни у одного из стволов.
        await startEditing(page);
        await expect(
          editCard(page, 'Gun A')
            .locator('div.space-y-1')
            .filter({ hasText: 'Penetration' })
            .locator('input'),
        ).toHaveValue('1');
        await editCard(page, 'Gun B').getByRole('checkbox').click();
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () => (await savedWeapons(page, id))?.ranged, {
            message: 'бронепробитие после сохранения',
          })
          .toEqual([
            expect.objectContaining({
              name: 'Gun A',
              equipped: false,
              penetration: '1',
            }),
            expect.objectContaining({
              name: 'Gun B',
              equipped: true,
              penetration: '3',
            }),
          ]);
      },
    );
  },
);

/**
 * ─── LANDMARK: SIMPLE POINTS STEPPER ──────────────────────────────────────
 * Безумие и Порча меняются плюсом/минусом на 1, без кнопки редактирования и
 * модалки; значение сразу уходит в лист и не уходит ниже нуля.
 */
test.describe('Безумие и Порча: плюс и минус', { tag: '@plugin:dh1' }, () => {
  test(
    'DH1: значение меняется на 1 и сохраняется',
    { tag: '@desktop' },
    async ({ page }) => {
      const username = `points-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const password = 'points-password-1';
      const registered = await page.request.post('/api/auth/register', {
        data: {
          username,
          password,
          displayName: 'Points QA',
          recoveryPhrase: 'amber cobalt lantern silver ember frost',
          consent: true,
          privacyVersion: PRIVACY_VERSION,
          termsVersion: TERMS_VERSION,
        },
      });
      expect([200, 201], 'регистрация аккаунта').toContain(registered.status());
      const created = await page.request.post('/api/characters', {
        data: { systemId: 'dh1', name: 'Points QA' },
      });
      expect([200, 201], 'создание dh1-листа').toContain(created.status());
      const { id } = (await created.json()) as { id: string };

      await signInViaUI(page, { username, password });
      await openApp(page, sheetPath(id));

      const increase = page.locator(
        '[data-testid="insanity-points-increase"]:visible',
      );
      const decrease = page.locator(
        '[data-testid="insanity-points-decrease"]:visible',
      );
      const value = () =>
        increase.locator('xpath=..').locator('span').innerText();
      const box = increase.locator(
        'xpath=ancestor::div[contains(@class,"flex h-full flex-col")][1]',
      );

      await expect(increase).toHaveCount(1);
      await expect(box.locator('input')).toHaveCount(0);
      // Просмотр: по-блочного карандаша нет, быстрые действия работают сразу.
      await expectViewMode(page);
      await expect(box.getByTestId('edit-button')).toHaveCount(0);

      await increase.click();
      await increase.click();
      await expect.poll(value).toBe('2');
      await decrease.click();
      await expect.poll(value).toBe('1');

      // Значение уже в листе: повторная загрузка показывает его же.
      await expect
        .poll(async () => {
          const response = await page.request.get('/api/characters');
          const list = (await response.json()) as Array<{
            id: string;
            insanityPoints?: { total: number };
          }>;
          return list.find((character) => character.id === id)?.insanityPoints
            ?.total;
        })
        .toBe(1);

      await page.reload();
      await page
        .locator('[data-testid="insanity-points-increase"]:visible')
        .waitFor();
      await expect
        .poll(() =>
          page
            .locator('[data-testid="insanity-points-increase"]:visible')
            .locator('xpath=..')
            .locator('span')
            .innerText(),
        )
        .toBe('1');

      // Ниже нуля не уходит: на нуле «−» отключена.
      await decrease.click();
      await expect
        .poll(() =>
          page
            .locator('[data-testid="insanity-points-decrease"]:visible')
            .locator('xpath=..')
            .locator('span')
            .innerText(),
        )
        .toBe('0');
      await expect(
        page.locator('[data-testid="insanity-points-decrease"]:visible'),
      ).toBeDisabled();
    },
  );
});

/**
 * ─── LANDMARK: TALENT NOTE DRAFT ──────────────────────────────────────────
 * Заметка таланта, сохранённая из поповера в чтении, должна попасть в
 * черновик правки. Иначе «Сохранить» записывает снимок, снятый при
 * монтировании секции, и заметка пропадает.
 */
test.describe(
  'заметка таланта переживает вход в правку',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'DH1: заметка из чтения видна в правке (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const talents = page.locator('#talents-section:visible').first();
        const note = 'Regression note from reading';
        const readCard = talents
          .locator('[data-sortable-id]')
          .filter({ hasText: 'Total Recall' })
          .first();
        const talentId = await readCard.getAttribute('data-sortable-id');

        // Поповер заметки в чтении: сохраняет сразу через updateCharacter.
        const readNotes = readCard
          .locator('button:not([data-testid="reorder-handle"])')
          .first();
        await readNotes.click();
        const readArea = page.getByPlaceholder(/Add notes/i).last();
        await readArea.fill(note);
        await readArea.evaluate((el) => (el as HTMLTextAreaElement).blur());
        await expect(readNotes).toHaveClass(/text-primary/);

        await startEditing(page);
        const editCard = talents
          .locator(`[data-sortable-id="${talentId}"]`)
          .first();
        await editCard
          .locator('button:not([data-testid="reorder-handle"])')
          .first()
          .click();
        await expect(page.getByPlaceholder(/Add notes/i).last()).toHaveValue(
          note,
        );

        // Чистим заметку, чтобы не менять общую фикстуру воркера.
        const editArea = page.getByPlaceholder(/Add notes/i).last();
        await editArea.fill('');
        await editArea.evaluate((el) => (el as HTMLTextAreaElement).blur());
        await page.keyboard.press('Escape');
        await leaveEditMode(page, 'save');
        await expectViewMode(page);
      },
    );
  },
);

/**
 * ─── LANDMARK: UNIFIED EDIT MODE ───────────────────────────────────────────
 * Единый режим правки: лист открывается в просмотре (карандашей и полей нет),
 * тумблер один, вход открывает все секции сразу; Add из просмотра включает
 * правку, пустой Add отбрасывается; автосохранение идёт по паузе/blur, а
 * выход с неотправленным черновиком спрашивает «Сохранить / Не сохранять /
 * Остаться». Эталонов у сценариев нет — проверки ассертами.
 */
test.describe('единый режим правки DH1', { tag: '@plugin:dh1' }, () => {
  test(
    'просмотр по умолчанию, один тумблер и правка всех секций (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expectViewMode(page);
      const toggle = editModeToggle(page);
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      const info = page.locator('#info-section:visible').first();
      const progression = page.locator('#progression-section:visible').first();
      const characteristics = page
        .locator('#characteristics-card:visible')
        .first();
      const skills = page.locator('#skills-talents-panel:visible').first();
      const equipment = page.locator('#equipment-section:visible').first();
      const inventory = page.locator('#inventory-section:visible').first();
      const talents = page.locator('#talents-section:visible').first();

      // В просмотре нет полей ввода существующих данных, а Add-кнопки видны.
      for (const selector of [
        '#info-section',
        '#progression-section',
        '#characteristics-card',
        '#skills-talents-panel',
        '#equipment-section',
        '#inventory-section',
      ]) {
        await expect(
          page.locator(`${selector}:visible input`),
          `${selector}: в просмотре нет полей ввода`,
        ).toHaveCount(0);
      }
      await expect(equipment.getByTestId('add-melee-weapon')).toBeVisible();
      await expect(equipment.getByTestId('add-ranged-weapon')).toBeVisible();
      await expect(
        talents.getByRole('button', { name: 'Add', exact: true }),
      ).toBeVisible();
      await expect(
        info.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();

      // Один вход открывает поля всех секций.
      await startEditing(page);
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveAttribute('aria-label', 'Done');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');

      await expectInputValue(info, 'Lucius Varn');
      await expect(progression.locator('#current-exp-edit')).toHaveValue(
        '2500',
      );
      await expect(progression.locator('#total-exp-edit')).toHaveValue('2200');
      await expect(characteristics.locator('input[type="number"]')).toHaveCount(
        9,
      );
      await expectInputValue(skills, 'Awareness');
      await expect(
        skills.getByLabel('Characteristic', { exact: true }).first(),
      ).toHaveValue('perception');
      await expectInputValue(equipment, 'Mono-sword');
      await expect(
        equipment.locator('input[type="number"]').first(),
      ).toHaveValue('4');
      await expectInputValue(inventory, 'Data-slate');
      await expect(
        inventory.locator('input[type="number"]').first(),
      ).toHaveValue('240');
      await expectInputValue(talents, 'Total Recall');
      await expect(
        info.getByRole('button', { name: 'Add condition' }),
      ).toBeVisible();

      // Выход без правок: диалога нет, снова просмотр.
      await leaveEditMode(page, 'save');
      await expectViewMode(page);
      await expect(toggle).toHaveAttribute('aria-label', 'Edit');
    },
  );

  test(
    'Add в просмотре: пустые умение и талант не сохраняются (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      const id = gameCharacterId('dh');
      await openApp(page, sheetPath(id));
      await expectViewMode(page);

      const puts: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'PUT' &&
          request.url().includes(`/api/characters/${id}`)
        ) {
          puts.push(request.postData() ?? '');
        }
      });

      const skillsPanel = page.locator('#skills-talents-panel:visible').first();
      const skillRows = skillsPanel.locator(
        '#skills-section [data-sortable-id]',
      );
      const skillRowsBefore = await skillRows.count();
      const skillsBefore = ((await readCharacter(page, id))?.skills ?? [])
        .length;

      // Add умения в просмотре включает правку и добавляет пустую строку.
      await skillsPanel
        .getByRole('button', { name: 'Add Basic', exact: true })
        .click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(skillRows).toHaveCount(skillRowsBefore + 1);
      await expect
        .poll(() =>
          skillRows
            .locator('input[aria-label="Name"]')
            .evaluateAll((inputs) =>
              inputs.map((input) => (input as HTMLInputElement).value),
            ),
        )
        .toContain('');
      // Пустая строка не уходит в лист: PUT не было, данные листа прежние.
      await page.waitForTimeout(300);
      expect(puts, 'пустой Add не отправляет PUT').toHaveLength(0);
      expect(
        ((await readCharacter(page, id))?.skills ?? []).length,
        'лист не изменился',
      ).toBe(skillsBefore);

      // «Готово» без правки: диалога нет, пустая строка исчезает.
      await leaveEditMode(page, 'save');
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(skillRows).toHaveCount(skillRowsBefore);

      // Add таланта: та же логика для второй коллекции.
      const talents = page.locator('#talents-section:visible').first();
      const talentRows = talents.locator('[data-sortable-id]');
      const talentRowsBefore = await talentRows.count();
      const talentsBefore = ((await readCharacter(page, id))?.talents ?? [])
        .length;

      await talents.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(talentRows).toHaveCount(talentRowsBefore + 1);
      await expect
        .poll(() =>
          talentRows
            .locator('input')
            .evaluateAll((inputs) =>
              inputs.map((input) => (input as HTMLInputElement).value),
            ),
        )
        .toContain('');
      await page.waitForTimeout(300);
      expect(puts, 'пустой Add таланта не отправляет PUT').toHaveLength(0);
      expect(
        ((await readCharacter(page, id))?.talents ?? []).length,
        'лист не изменился',
      ).toBe(talentsBefore);

      await leaveEditMode(page, 'save');
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(talentRows).toHaveCount(talentRowsBefore);
    },
  );

  test(
    'автосохранение: пауза, склейка ввода и blur (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const id = await openFreshDhSheet(page, context, 'dh1-autosave');
      await expectViewMode(page);
      await startEditing(page);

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

      // Серия быстрых правок склеивается в один PUT по паузе автосохранения.
      const savedByPause = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await spent.fill('');
      await spent.pressSequentially('2215', { delay: 80 });
      await savedByPause;
      await page.waitForTimeout(300);
      expect(puts, 'одна запись на серию быстрых правок').toHaveLength(1);
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(2215);

      // blur (focusout) досылает черновик, не дожидаясь паузы.
      const info = page.locator('#info-section:visible').first();
      const nameInput = info.getByRole('textbox', { name: 'Name' });
      const savedByBlur = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/characters/${id}`) &&
          response.request().method() === 'PUT' &&
          response.status() === 200,
      );
      await nameInput.fill('Auto Save QA');
      await nameInput.blur();
      await savedByBlur;
      await expect
        .poll(async () => (await readCharacter(page, id))?.name)
        .toBe('Auto Save QA');

      // Выход из правки: черновиков нет, диалога нет.
      await leaveEditMode(page, 'save');
      await expectViewMode(page);
      await expect(
        page.locator('#info-section:visible').first().getByText('Auto Save QA'),
      ).toBeVisible();
    },
  );

  test(
    'диалог выхода: «Сохранить / Не сохранять / Остаться» (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      const id = await openFreshDhSheet(page, context, 'dh1-dialog');
      await expectViewMode(page);
      await startEditing(page);

      const progression = page.locator('#progression-section:visible').first();
      const spent = progression.locator('#total-exp-edit');
      await expect(spent).toHaveValue('2200');
      const toggle = editModeToggle(page);

      // «Остаться»: заполнить поле и сразу нажать «Готово» — решение за
      // диалогом, а не за blur (тумблер не размывает поле).
      await spent.fill('2300');
      await toggle.click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Unsaved Changes');
      await expect(
        dialog.getByRole('button', { name: 'Save & Continue', exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Discard Changes', exact: true }),
      ).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(spent).toHaveValue('2300');

      // «Остаться» оставляет черновик: выходим с сохранением — 2300 на диске.
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(2300);

      // «Не сохранять»: новое значение не уходит на сервер и откатывается.
      await startEditing(page);
      const spentDiscard = page
        .locator('#progression-section:visible')
        .first()
        .locator('#total-exp-edit');
      await spentDiscard.fill('2400');
      await leaveEditMode(page, 'discard');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await openApp(page, sheetPath(id));
      const reloaded = page.locator('#progression-section:visible').first();
      await expect(reloaded.getByTestId('total-exp-spent-value')).toHaveText(
        '2300',
      );
      expect((await readCharacter(page, id))?.totalExpSpent).toBe(2300);

      // «Сохранить»: значение уходит PUT и переживает reload.
      await startEditing(page);
      const spentAgain = page
        .locator('#progression-section:visible')
        .first()
        .locator('#total-exp-edit');
      await spentAgain.fill('2500');
      await leaveEditMode(page, 'save');
      await expect
        .poll(async () => (await readCharacter(page, id))?.totalExpSpent)
        .toBe(2500);
      await openApp(page, sheetPath(id));
      await expect(
        page
          .locator('#progression-section:visible')
          .first()
          .getByTestId('total-exp-spent-value'),
      ).toHaveText('2500');
    },
  );
});
