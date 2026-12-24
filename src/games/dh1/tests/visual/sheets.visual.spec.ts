import { expect, test, type Locator } from '@playwright/test';

import {
  expectNoBrokenWords,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectThemeFont,
  gameCharacterId,
  openApp,
  openDialog,
  openMobileSection,
  prepare,
  screenshotElement,
  screenshotPage,
  sheetPath,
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
 * Лист Dark Heresy 1-й редакции в режиме чтения (без нажатия Edit).
 *
 * Уникальные экраны DH: инфо, прогрессия, характеристики, навыки, таланты,
 * снаряжение, инвентарь.
 *
 * Desktop снимает элементы целиком, mobile — секции компактного сайдбара.
 */

test.describe('лист Dark Heresy — чтение', { tag: '@plugin:dh1' }, () => {
  test(
    'desktop: верх, инфо, прогрессия, характеристики (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expect(
        page.getByRole('heading', { name: 'Lucius Varn' }),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'лист Dark Heresy (en)');
      await screenshotPage(page, 'sheet-dh-top-en.png');

      await screenshotElement(
        page.locator('#info-section:visible').first(),
        'sheet-dh-info-en.png',
      );
      await screenshotElement(
        page.locator('#progression-section:visible').first(),
        'sheet-dh-progression-en.png',
      );
      await screenshotElement(
        page.locator('#characteristics-card:visible').first(),
        'sheet-dh-characteristics-en.png',
      );
    },
  );

  test(
    'desktop: навыки, таланты, снаряжение, инвентарь (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await screenshotElement(
        page.locator('#skills-talents-panel:visible').first(),
        'sheet-dh-skills-en.png',
      );
      await screenshotElement(
        page.locator('#skills-talents-content:visible').first(),
        'sheet-dh-talents-en.png',
      );
      await screenshotElement(
        page.locator('#equipment-section:visible').first(),
        'sheet-dh-equipment-en.png',
      );
      await screenshotElement(
        page.locator('#inventory-section:visible').first(),
        'sheet-dh-inventory-en.png',
      );
    },
  );

  test(
    'mobile: секции компактного сайдбара (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await screenshotPage(page, 'sheet-dh-mobile-info-en.png');

      await openMobileSection(page, 'Experience', 'progression-section');
      await screenshotPage(page, 'sheet-dh-mobile-progression-en.png');

      await openMobileSection(page, 'Skills', 'skills-section');
      await screenshotPage(page, 'sheet-dh-mobile-skills-en.png');

      await openMobileSection(page, 'Talents & Traits', 'talents-section');
      await expect(page.getByText('Total Recall')).toBeVisible();
      await screenshotPage(page, 'sheet-dh-mobile-talents-en.png');

      await openMobileSection(page, 'Equipment', 'equipment-section');
      await expect(
        page.locator('#equipment-section:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-mobile-equipment-en.png');

      await openMobileSection(page, 'Inventory', 'inventory-section');
      await expect(
        page.locator('#inventory-section:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dh-mobile-inventory-en.png');
    },
  );
});

/**
 * ─── LANDMARK: HIT LOCATIONS ON NARROW SCREENS ────────────────────────────
 * Блок попаданий (схема 1d100 по частям тела) раньше был скрыт на <md.
 * Теперь на телефоне он живёт во вкладке «Информация», а на планшете
 * остаётся в правой колонке листа.
 */
test.describe(
  'локации попаданий на узких экранах',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'мобильный и планшет показывают локации',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        // Доспех — внизу вкладки «Информация», без отдельной вкладки.
        await openMobileSection(page, 'Info', 'info-section');
        const info = page.locator('#info-section:visible').first();
        await expect(info.getByText('(1-10)')).toBeVisible();
        await expect(info.getByText('(86-00)')).toBeVisible();
        await expect(info.getByText('(31-70)')).toBeVisible();

        // Блок локаций — отдельная карточка внутри вкладки, а не строка
        // внутри карточки «Информация»: эталон стережёт ширину и отступы.
        await screenshotElement(
          page.locator('[data-testid="armor-display"]:visible').first(),
          'sheet-dh-mobile-armor-en.png',
        );

        // Планшет: та же схема видна в правой колонке листа.
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.waitForTimeout(500);
        await expect(page.getByText('(1-10)').first()).toBeVisible();
        await expect(page.getByText('(86-00)').first()).toBeVisible();
      },
    );
  },
);

/**
 * ─── LANDMARK: CUSTOM RESOURCES IN ITEMS ──────────────────────────────────
 * «Пользовательские ресурсы» — счётчики, а не предметы (схема не менялась),
 * но игрок видит их внутри вкладки «Предметы», а не отдельной карточкой.
 */
test.describe(
  'пользовательские ресурсы внутри «Предметов»',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'ресурсы рендерятся в инвентаре и только там',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const inventory = page.locator('#inventory-section:visible').first();
        await expect(
          inventory.getByText('Custom Resources', { exact: true }),
        ).toBeVisible();
        await expect(
          page
            .getByText('Custom Resources', { exact: true })
            .filter({ visible: true }),
        ).toHaveCount(1);
      },
    );
  },
);

/**
 * ─── LANDMARK: DH1 TABLET ─────────────────────────────────────────────────
 * Полоса 768..1299px — та, где жили оба последних вёрстко-бага листа
 * (двухрядная шапка и «уезжание» шапки/левого меню при масштабе интерфейса).
 * Сценарий листа принадлежит игре, поэтому эталоны планшета лежат здесь, а
 * не в host-проекте `tablet`.
 */
test.describe('лист Dark Heresy 1e — планшет', { tag: '@plugin:dh1' }, () => {
  test(
    'tablet 1024x768: верх листа и компактный вид в одну колонку (en)',
    { tag: '@tablet' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await expect(
        page.getByRole('heading', { name: 'Lucius Varn' }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expect(page.locator('#info-section:visible').first()).toBeVisible();
      await expectNoBrokenWords(
        page,
        '#info-section [class*="_metaGrid"]',
        'DH1 «Информация» на планшете 1024 (en)',
      );
      await screenshotPage(page, 'sheet-dh-tablet-top-en.png');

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
      await screenshotPage(page, 'sheet-dh-tablet-compact-en.png');
    },
  );

  test(
    'tablet 1024x768: диалог заметок (en)',
    { tag: '@tablet' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));
      const dialog = await openDialog(page, 'Notes', false);
      await expect(
        dialog.getByRole('heading', { name: 'Character Notes' }),
      ).toBeVisible();
      await screenshotElement(dialog, 'dialog-dh-tablet-notes-en.png');
    },
  );
});

/**
 * Шрифт темы DH1: заголовки идут Cormorant Garamond в обеих локалях.
 * Проверяем не только класс на обёртке, но и фактическое семейство дочернего
 * заголовка — CSS-модуль плагина должен победить утилиту `font-headline`.
 */
test.describe(
  'лист Dark Heresy 1e — планшет, портрет',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'tablet 820x1180: «Информация» (ru) — две колонки и целые слова',
      { tag: '@tablet' },
      async ({ page, context }) => {
        await page.setViewportSize({ width: 820, height: 1180 });
        await prepare(context, { language: 'ru' });
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const info = page.locator('#info-section:visible').first();
        await info.scrollIntoViewIfNeeded();
        await waitForScrollSettled(page);
        await expectNoBrokenWords(
          page,
          '#info-section [class*="_metaGrid"]',
          'DH1 «Информация» 820×1180 (ru)',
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
        await screenshotElement(info, 'sheet-dh-info-tablet-ru.png');
      },
    );
  },
);

test.describe('лист Dark Heresy — шрифт темы', { tag: '@plugin:dh1' }, () => {
  test(
    'desktop: Cormorant Garamond в en и ru',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));
      await expectThemeFont(page, 'dhcormorant');

      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dh')));
      const { cyrillicLoaded } = await expectThemeFont(page, 'dhcormorant');
      expect(cyrillicLoaded, 'кириллическое подмножество загружено').toBe(true);
      await expectNoRawI18nKeys(page, 'лист Dark Heresy: шрифт (ru)');
    },
  );

  test(
    'mobile: шрифт темы применяется',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));
      await expectThemeFont(page, 'dhcormorant');
    },
  );
});

test(
  'mobile: точки характеристик — зона нажатия 24x24',
  { tag: '@mobile' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh')));

    // Точка на вид остаётся 12 px, но бокс 24x24: проверяем не пиксели, а
    // попадание по краю увеличенной зоны — именно там раньше был промах.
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
 * ─── LANDMARK: DH1 COUNTER TOUCH TARGETS ──────────────────────────────────
 * Счётчики «−/+» у Ранов, Судьбы, Усталости, Безумия и Порчи — общий
 * `Stepper`: видимый квадрат 24×24, но зона нажатия на телефоне 40×40.
 * Проверяем обе величины, отсутствие выхода за карточку (её контент
 * обрезает overflow-hidden) и непересечение соседних кнопок: зона нажатия
 * не должна ломать раскладку 412.
 */
test(
  'mobile: тач-цели счётчиков ≥40 px и не выходят за карточки',
  { tag: '@mobile' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh')));

    const buttons = [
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

    const boxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];
    for (const button of buttons) {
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
    // открывает поповер.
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
 * ─── LANDMARK: DH1 COUNTER DESKTOP GEOMETRY ────────────────────────────────
 * На десктопе у счётчиков нет прозрачной зоны: внешняя кнопка и видимый
 * квадрат совпадают (24×24). Проверяем все счётчики — Раны/Судьба/Усталость
 * в панели навыков и Безумие/Порча в панели снаряжения — на попадание в
 * карточку и отсутствие пересечений.
 */
test(
  'desktop: счётчики — квадрат 24 px, зона 24 px, не выходят за карточки',
  { tag: '@desktop' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh')));

    const buttons = [
      page.locator('[data-testid="wounds-points-decrease"]:visible'),
      page.locator('[data-testid="wounds-points-increase"]:visible'),
      page.locator('[data-testid="fate-points-decrease"]:visible'),
      page.locator('[data-testid="fate-points-increase"]:visible'),
      page.locator('[data-testid="fatigue-points-decrease"]:visible'),
      page.locator('[data-testid="fatigue-points-increase"]:visible'),
      page.locator('[data-testid="insanity-points-decrease"]:visible'),
      page.locator('[data-testid="insanity-points-increase"]:visible'),
      page.locator('[data-testid="corruption-points-decrease"]:visible'),
      page.locator('[data-testid="corruption-points-increase"]:visible'),
    ];

    const boxes: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];
    for (const button of buttons) {
      const { box } = await expectStepperGeometry(
        button,
        24,
        'счётчик (desktop)',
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
 * ─── LANDMARK: DH1 TALENTS_GRID ────────────────────────────────────────────
 * Секция «Умения и таланты» живёт в панели, ширина которой меняется: рядом
 * стоит снаряжение, которое можно свернуть, а в компактном виде листа панель
 * занимает всю ширину. Сетка обязана идти по ширине ПАНЕЛИ (контейнерные
 * запросы), а не окна: иначе на планшете и в компакте карточки талантов
 * остаются одной узкой колонкой с пустотой справа.
 */
test.describe('DH1: сетка умений и талантов', { tag: '@plugin:dh1' }, () => {
  test(
    'узкая панель — одна колонка, свёрнутое снаряжение — две',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      const talents = page.locator('#talents-section [class*="talents"]');
      await expect(talents).toHaveCount(1);
      const columnCount = () =>
        talents.evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );

      expect(await columnCount(), 'узкая панель — одна колонка').toBe(1);

      // Таблица умений не должна уезжать в горизонтальный скролл внутри себя.
      const tableFits = await page.evaluate(() => {
        const table = document.querySelector<HTMLElement>(
          '#skills-section table',
        )!;
        return (
          table.offsetWidth <=
          (table.parentElement as HTMLElement).offsetWidth + 1
        );
      });
      expect(tableFits, 'таблица умений влезает в колонку').toBe(true);

      await page.getByTestId('collapse-equipment-panel').click();
      await expect.poll(columnCount, { timeout: 5_000 }).toBe(2);

      // Кадр — именно про таланты: подводим секцию к верху, иначе снимок
      // показывает верх листа и ничего не говорит о второй колонке.
      await page.evaluate(() => {
        const main = document.querySelector('main');
        const section = document.getElementById('talents-section');
        if (!main || !section) return;
        const top =
          section.getBoundingClientRect().top -
          main.getBoundingClientRect().top +
          main.scrollTop;
        main.scrollTo({ top });
      });
      await waitForScrollSettled(page);
      await screenshotPage(page, 'sheet-dh-talents-wide-en.png');
      await expectNoHorizontalOverflow(page);
    },
  );
});

/**
 * ─── LANDMARK: DH1 XP ACTIONS ──────────────────────────────────────────────
 * Действия над опытом — иконки в одну строку: раньше три текстовые кнопки
 * переносились в 2–3 ряда в узкой панели и на планшете, выдавливая заголовок.
 * Отдельно проверяем, что тумблер «скрыть заметки» убирает иконки заметок у
 * характеристик и в карточке, и в компактной полосе: там проверки не было.
 */
test.describe(
  'DH1: опыт и заметки характеристик',
  { tag: '@plugin:dh1' },
  () => {
    test(
      'кнопки опыта — в один ряд (desktop)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const buttons = ['Add XP', 'Spend XP', 'XP log'].map((name) =>
          page.getByRole('button', { name, exact: true }),
        );
        for (const button of buttons) await expect(button).toBeVisible();

        const tops = await Promise.all(
          buttons.map(async (button) =>
            Math.round((await button.boundingBox())!.y),
          ),
        );
        expect(new Set(tops).size, 'кнопки опыта в один ряд').toBe(1);

        const headerHeight = await page.evaluate(() => {
          const card = document.querySelector('#progression-section');
          const header = card?.firstElementChild;
          return header ? Math.round(header.getBoundingClientRect().height) : 0;
        });
        expect(headerHeight, 'шапка опыта в одну строку').toBeLessThan(90);
      },
    );

    test(
      'скрыть заметки убирает иконки в карточке характеристик (desktop)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const card = page.locator('#characteristics-card');
        const noteButtons = card.getByRole('button', { name: /- Notes$/ });
        await expect(noteButtons.first()).toBeVisible();

        await page
          .getByTestId('app-header')
          .getByRole('button', { name: 'Hide Notes', exact: true })
          .click();
        await expect(noteButtons).toHaveCount(0);
      },
    );

    test(
      'скрыть заметки убирает иконки в компактной полосе (mobile)',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        await openApp(page, sheetPath(gameCharacterId('dh')));

        const band = page.getByTestId('characteristics-compact');
        const noteButtons = band.getByRole('button', { name: /- Notes$/ });
        await expect(noteButtons.first()).toBeVisible();

        await page
          .getByRole('navigation')
          .getByRole('button', { name: 'Hide Notes', exact: true })
          .click();
        await expect(noteButtons).toHaveCount(0);
      },
    );
  },
);

/*
    Чекбоксы умений — быстрая отметка, как точки характеристик: работают в
    просмотре и сохраняются сразу, без режима правки. Кумулятивность остаётся:
    +10 доступен только после «Умелый».
  */
test(
  'умения: чекбоксы работают без режима правки',
  { tag: '@desktop' },
  async ({ page, context }) => {
    await prepare(context);
    await openApp(page, sheetPath(gameCharacterId('dh')));

    const row = page.locator('#skills-section tbody tr').first();
    const skilled = row.getByRole('checkbox').first();
    const plus10 = row.getByRole('checkbox').nth(1);
    await expect(skilled).toBeEnabled();

    const before = (await skilled.getAttribute('aria-checked')) === 'true';
    await skilled.click();
    await expect(skilled).toHaveAttribute(
      'aria-checked',
      before ? 'false' : 'true',
    );
    if (before) {
      await expect(plus10, '+10 ждёт «Умелый»').toBeDisabled();
    }

    // Отметка сохраняется сразу: после перезагрузки состояние то же.
    await page.reload();
    await expect(
      page
        .locator('#skills-section tbody tr')
        .first()
        .getByRole('checkbox')
        .first(),
    ).toHaveAttribute('aria-checked', before ? 'false' : 'true');
  },
);

test.describe('DH1: зарплата', { tag: '@plugin:dh1' }, () => {
  test(
    'кнопка прибавляет месячный доход к капиталу',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      const inventory = page.locator('#inventory-section:visible').first();
      await expect(inventory.getByText('240', { exact: true })).toBeVisible();
      const salary = page.getByTestId('dh1-collect-salary');
      await expect(salary).toHaveText(/Collect salary/i);
      await salary.click();
      await expect(inventory.getByText('330', { exact: true })).toBeVisible();
    },
  );
});

/**
 * ─── LANDMARK: SHEET_COLLAPSE_PREFERENCE ──────────────────────────────────
 * Свёрнутость блоков — предпочтение устройства: игрок сворачивает «Навыки»
 * или панель снаряжения ради широких талантов и ждёт тот же вид после
 * перезагрузки. Хранится в localStorage, а не в листе: экспорт не меняется.
 */
test.describe('DH1: свёрнутость блоков', { tag: '@plugin:dh1' }, () => {
  test(
    'свёрнутые «Навыки» переживают перезагрузку',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      const skills = page.locator('#skills-section');
      // В секции две таблицы — базовые и продвинутые навыки.
      await expect(skills.locator('table').first()).toBeVisible();

      await skills.getByRole('button', { name: 'Skills' }).click();
      await expect(page.locator('#skills-section table')).toHaveCount(0);
      expect(
        await page.evaluate(() =>
          localStorage.getItem('sheet-collapse:v1:skills-section'),
        ),
        'свёрнутость записана',
      ).toBe('0');

      await page.reload();
      await expect(page.locator('#skills-section table')).toHaveCount(0);

      await page
        .locator('#skills-section')
        .getByRole('button', { name: 'Skills' })
        .click();
      await expect(page.locator('#skills-section table').first()).toBeVisible();
      expect(
        await page.evaluate(() =>
          localStorage.getItem('sheet-collapse:v1:skills-section'),
        ),
        'раскрытие тоже записано',
      ).toBe('1');
    },
  );

  test(
    'свёрнутая панель снаряжения переживает перезагрузку',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dh')));

      await page.getByTestId('collapse-equipment-panel').click();
      await expect(page.locator('#equipment-section')).toHaveCount(0);
      expect(
        await page.evaluate(() =>
          localStorage.getItem('sheet-collapse:v1:equipment-panel-collapsed'),
        ),
      ).toBe('1');

      await page.reload();
      await expect(page.locator('#equipment-section')).toHaveCount(0);

      await page
        .getByRole('button', { name: /Equipment, Inventory & Corruption/ })
        .click();
      await expect(page.locator('#equipment-section')).toHaveCount(1);
      expect(
        await page.evaluate(() =>
          localStorage.getItem('sheet-collapse:v1:equipment-panel-collapsed'),
        ),
      ).toBe('0');
    },
  );
});
