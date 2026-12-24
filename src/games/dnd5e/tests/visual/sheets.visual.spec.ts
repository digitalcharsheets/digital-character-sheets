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
  expectNoBrokenWords,
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  expectThemeFont,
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
  waitForScrollSettled,
} from '../../../../../tests/visual/helpers';
import { expectStepperStandard } from './touch-targets';

/**
 * Лист D&D 5e в режиме чтения (без нажатия Edit).
 *
 * Система снимается отдельно от хоста: уникальные экраны D&D — характеристики,
 * спасброски, навыки, бой, атаки, инвентарь, настройка, заклинания, спутники,
 * нарратив, инфо, божественные дары.
 *
 * Desktop снимает элементы целиком, mobile — секции компактного сайдбара.
 */

/** Лист по id из API (владелец — сессия страницы). */
async function readCharacter(page: Page, id: string) {
  return (await fetchCharacters(page)).find((character) => character.id === id);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Прямоугольники пересекаются больше чем на полпикселя. */
function intersects(a: Box, b: Box): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + 0.5 &&
    Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 0.5
  );
}

/**
 * UI-21: зазор между словами в uppercase-micro-label. Range-рамка даёт
 * расстояние между боксами слов без боковых просветов глифов (~1.25 px при
 * 10 px), поэтому порог 3.5 px соответствует видимому зазору ≥4 px.
 */
async function expectMicroTitleWordGap(title: Locator, label: string) {
  await expect(title).toBeVisible();
  const metrics = await title.evaluate((element) => {
    const node = element.firstChild;
    const text = (node?.textContent ?? '').trim();
    const space = text.indexOf(' ');
    if (!node || space < 0) {
      return { gap: -1, wordSpacing: '0px', text };
    }
    const first = document.createRange();
    first.setStart(node, 0);
    first.setEnd(node, space);
    const second = document.createRange();
    second.setStart(node, space + 1);
    second.setEnd(node, text.length);
    return {
      gap:
        second.getBoundingClientRect().left -
        first.getBoundingClientRect().right,
      wordSpacing: getComputedStyle(element).wordSpacing,
      text,
    };
  });
  expect(metrics.text, `${label}: заголовок из двух слов`).toContain(' ');
  expect(
    Number.parseFloat(metrics.wordSpacing),
    `${label}: word-spacing включён`,
  ).toBeGreaterThan(0);
  expect(
    metrics.gap,
    `${label}: зазор между словами ≥4 px`,
  ).toBeGreaterThanOrEqual(3.5);
}

/**
 * Временный лист на отдельном аккаунте: копия богатой фикстуры, чтобы
 * сценарии с реальной записью не меняли общий лист воркера и его эталоны.
 */
async function openFreshDndSheet(
  page: Page,
  context: BrowserContext,
  prefix: string,
): Promise<string> {
  const payload = await seededCharacterPayload('dnd');
  await prepare(context, { authenticated: false, theme: 'light' });
  const account = await registerAccount(page, prefix, 'DND QA');
  const id = await createCharacterViaApi(page, {
    ...payload,
    name: `QA ${prefix}`,
  });
  await signInViaUI(page, account);
  await openApp(page, sheetPath(id));
  return id;
}

test.describe('лист D&D — чтение', { tag: '@plugin:dnd5e' }, () => {
  test(
    'desktop: верх, характеристики и бой (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
      // На десктопе имя и подзаголовок остаются в шапке (UI-45).
      await expect(
        page
          .getByTestId('app-header')
          .getByText('Lvl 7 Elf Wizard | Sage', { exact: true }),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'лист D&D (en)');

      // UI-51/DQ-X2: в просмотре «EXP to add» + поле + «Add experience»
      // работают сразу; старой подписи «EXP to Count» нет.
      const progressionTop = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        progressionTop.getByText('EXP to add', { exact: true }),
      ).toBeVisible();
      await expect(
        progressionTop.getByRole('spinbutton', { name: 'EXP to add' }),
      ).toBeVisible();
      await expect(
        progressionTop.getByRole('button', {
          name: 'Add experience',
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        progressionTop.getByText('EXP to Count', { exact: true }),
      ).toHaveCount(0);

      // UI-21: в EN-микро-заголовках слова не сливаются («DIVINE BOONS»,
      // «PROFICIENCY BONUS»); зазор ≥4 px обеспечивает word-spacing MicroTitle.
      await expectMicroTitleWordGap(
        page
          .locator('#divine-boons-section span')
          .filter({ hasText: /^Divine Boons$/ })
          .first(),
        'Divine Boons',
      );
      await expectMicroTitleWordGap(
        page
          .locator('.dnd-sheet span')
          .filter({ hasText: /^Proficiency Bonus$/ })
          .first(),
        'Proficiency Bonus',
      );

      await screenshotPage(page, 'sheet-dnd-top-en.png');

      // Add-кнопки видны в просмотре; по-блочных карандашей/дискет нет.
      await expect(
        page.getByRole('button', { name: 'Add Companion', exact: true }),
        'Add Companion видна в просмотре',
      ).toBeVisible();
      const attacksPreview = page
        .locator('#attacks-and-spellcasting-box:visible')
        .first();
      await expect(
        attacksPreview.getByRole('button', {
          name: 'Add Attack',
          exact: true,
        }),
        'Add Attack видна в просмотре',
      ).toBeVisible();
      // UI-50: общий заголовок карточки один, блок атак подписан отдельно.
      await expect(
        attacksPreview.getByText('Attack & Spellcasting', { exact: true }),
      ).toHaveCount(1);
      await expect(
        attacksPreview.getByText('Attacks', { exact: true }),
      ).toBeVisible();

      // UI-49: раса из списка `DND_RACES` читается переводом, а не сырым
      // значением «High Elf» вне списка.
      await expect(
        page
          .locator('#character-info-card:visible')
          .first()
          .getByText('Elf', { exact: true }),
      ).toBeVisible();
      // UI-53: имя в Character Info не обрезается: переносится и есть title.
      const infoName = page
        .locator('#character-info-card:visible')
        .first()
        .getByText('Seraphina Vael', { exact: true });
      await expect(infoName).toHaveAttribute('title', 'Seraphina Vael');
      expect(
        await infoName.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
        'имя в Character Info не обрезано',
      ).toBe(true);
      await screenshotElement(
        page.locator('#character-info-card:visible').first(),
        'sheet-dnd-info-en.png',
      );
      await screenshotElement(
        page.locator('#stats-card:visible').first(),
        'sheet-dnd-stats-en.png',
      );
      await screenshotElement(
        page.locator('#saving-throws-card:visible').first(),
        'sheet-dnd-saves-en.png',
      );
      await screenshotElement(
        page.locator('#skills-card:visible').first(),
        'sheet-dnd-skills-en.png',
      );
      await screenshotElement(
        page.locator('#hit-points-card:visible').first(),
        'sheet-dnd-combat-en.png',
      );
      // Смерть/спасброски и истощение — отдельная карточка ниже HP; без неё
      // цветовая шкала не попадала ни в один эталон.
      await screenshotElement(
        page.locator('#death-saves-exhaustion-card:visible').first(),
        'sheet-dnd-death-saves-en.png',
      );
      // Стандарт счётчика «−/+» на десктопе: наружная кнопка 24×24, видимый
      // квадрат 24×24, иконка 16×16 (см. `touch-targets.ts`).
      await expectStepperStandard(
        page.locator('#death-saves-exhaustion-card:visible').first(),
        'D&D: спасброски и истощение (desktop)',
        24,
        { minControls: 6 },
      );
      // Кости хитов: кнопка долгого отдыха активна при живом персонаже,
      // подсказка про короткий отдых на месте.
      const hitDice = page.locator('#hit-dice-card:visible').first();
      await expect(hitDice).toBeVisible();
      await expect(
        hitDice.getByRole('button', { name: 'Long Rest' }),
      ).toBeEnabled();
      await expect(
        hitDice.getByText('Short rest: spend Hit Dice manually', {
          exact: false,
        }),
      ).toBeVisible();
      await expectStepperStandard(hitDice, 'D&D: кости хитов (desktop)', 24, {
        minControls: 2,
      });
      // Ресурсы боя: по паре кнопок на каждый ресурс (плюс кнопка заметок,
      // которая степпером не считается).
      const resources = page.locator('#combat-resources-card:visible').first();
      await expect(resources).toBeVisible();
      await expectStepperStandard(resources, 'D&D: ресурсы (desktop)', 24, {
        minControls: 4,
      });
      const attacksBox = page
        .locator('#attacks-and-spellcasting-box:visible')
        .first();
      await screenshotElement(attacksBox, 'sheet-dnd-attacks-en.png');
      // Тип урона из схемы v3 виден в бою.
      await expect(attacksBox.getByText('Fire', { exact: true })).toBeVisible();
      await screenshotElement(
        page.locator('#divine-boons-section:visible').first(),
        'sheet-dnd-divine-boons-en.png',
      );
    },
  );

  test(
    'desktop: инвентарь, заклинания, спутники, нарратив (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await screenshotElement(
        page.locator('#inventory-box:visible').first(),
        'sheet-dnd-inventory-en.png',
      );
      await screenshotElement(
        page.locator('#attunement-card:visible').first(),
        'sheet-dnd-attunement-en.png',
      );
      await screenshotElement(
        page.locator('#spells-section:visible').first(),
        'sheet-dnd-spells-en.png',
      );
      // Максимум ячеек — `Stepper` в шапке, текущие — пара `StepButton`
      // вокруг пипсов; на десктопе у всех наружная кнопка 24×24.
      await expectStepperStandard(
        page.locator('#spells-section:visible').first(),
        'D&D: заклинания (desktop)',
        24,
        { minControls: 18 },
      );
      // Признак «подготовлено» из схемы v3.
      await expect(
        page.locator('#spells-section:visible').getByTitle('Prepared').first(),
      ).toBeVisible();
      await screenshotElement(
        page.locator('#companions-section:visible').first(),
        'sheet-dnd-companions-en.png',
      );
      await expect(page.getByText('Ember')).toBeVisible();

      await screenshotElement(
        page.locator('#narrative-section:visible').first(),
        'sheet-dnd-narrative-en.png',
      );
      await expect(page.getByText('Arcane Recovery').first()).toBeVisible();
      // Союзники из схемы v3 видны в нарративе.
      await expect(page.getByText('The Lantern Guild')).toBeVisible();
    },
  );

  test(
    'mobile: секции компактного сайдбара (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);

      // UI-51/DQ-X2: в мобильном просмотре поле и «Add experience» на месте.
      const mobileProgression = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        mobileProgression.getByText('EXP to add', { exact: true }),
      ).toBeVisible();
      await expect(
        mobileProgression.getByRole('button', {
          name: 'Add experience',
          exact: true,
        }),
      ).toBeVisible();

      await screenshotPage(page, 'sheet-dnd-mobile-info-en.png');

      await openMobileSection(page, 'Ability Scores', 'stats-section');
      await expect(
        page.locator('#saving-throws-card:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-stats-en.png');

      await openMobileSection(page, 'Combat Stats', 'combat-section');
      await expect(
        page.locator('#hit-points-card:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-combat-en.png');
      await screenshotElement(
        page.locator('#death-saves-exhaustion-card:visible').first(),
        'sheet-dnd-mobile-death-saves-en.png',
      );
      // Телефон: видимый квадрат остаётся 24×24, а наружная зона нажатия
      // растёт до 40×40 (`icon-xs-touch`) — у всех счётчиков боя.
      await expectStepperStandard(
        page.locator('#combat-section:visible').first(),
        'D&D: бой (mobile)',
        40,
        { minControls: 12 },
      );

      await openMobileSection(
        page,
        'Inventory & Attunement',
        'inventory-section',
      );
      await expect(
        page.locator('#inventory-box:visible').first(),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-inventory-en.png');

      await openMobileSection(page, 'Spells', 'spells-section');
      await expect(
        page.locator('main').getByRole('heading', { name: 'Spell List' }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-spells-en.png');
      await expectStepperStandard(
        page.locator('#spells-section:visible').first(),
        'D&D: заклинания (mobile)',
        40,
        { minControls: 18 },
      );

      await openMobileSection(page, 'Companions', 'companions-section');
      await expect(page.getByText('Ember')).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-companions-en.png');
    },
  );

  test(
    'mobile: Companions и вдохновение без наложения',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));
      await openMobileSection(page, 'Companions', 'companions-section');

      const heading = page.getByRole('heading', {
        name: 'Companions',
        exact: true,
      });
      const addButton = page.getByRole('button', { name: 'Add Companion' });
      await expect(heading).toBeVisible();
      await expect(addButton).toBeVisible();
      await expect(heading).toHaveText('Companions');

      const title = await heading.boundingBox();
      const button = await addButton.boundingBox();
      expect(title && button, 'заголовок и кнопка имеют размер').toBeTruthy();
      // Прямоугольники не пересекаются: либо по горизонтали, либо кнопка
      // перенесена на вторую строку и они разделены по вертикали.
      const separated =
        title!.x + title!.width <= button!.x + 1 ||
        button!.x + button!.width <= title!.x + 1 ||
        title!.y + title!.height <= button!.y + 1 ||
        button!.y + button!.height <= title!.y + 1;
      expect(
        separated,
        `заголовок ${JSON.stringify(title)} и кнопка ${JSON.stringify(button)} пересекаются`,
      ).toBe(true);

      const inspiration = page.getByRole('group', { name: 'Inspiration' });
      await expect(inspiration).toBeVisible();
      for (const action of ['Decrease', 'Increase']) {
        const target = inspiration.getByRole('button', { name: action });
        const box = await target.boundingBox();
        expect(box, `кнопка ${action} имеет размер`).not.toBeNull();
        expect(box!.width, `ширина ${action}`).toBeGreaterThanOrEqual(32);
        expect(box!.height, `высота ${action}`).toBeGreaterThanOrEqual(32);
      }

      // На телефоне имя и подзаголовок в шапке скрыты (UI-45): данные есть
      // во вкладке «Информация», а шапка отдаёт место логотипу и действиям.
      const header = page.getByTestId('app-header');
      await expect(
        header.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toHaveCount(0);
      await expect(header.getByText(/^Lvl 7 /)).toBeHidden();
      await expect(
        header.getByRole('link', { name: 'Back to Dashboard' }),
      ).toBeVisible();
    },
  );

  test(
    'mobile: шапка без имени — логотип, Inspiration и действия не пересекаются',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      const header = page.getByTestId('app-header');
      // UI-45: имя и подзаголовок на телефоне скрыты, логотип не сжимается.
      await expect(
        header.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toHaveCount(0);
      await expect(header.getByText(/^Lvl 7 /)).toBeHidden();

      const logo = header.getByRole('link', { name: 'Back to Dashboard' });
      await expect(logo).toBeVisible();
      const logoBox = await logo.boundingBox();
      expect(logoBox, 'логотип имеет геометрию').not.toBeNull();
      expect(
        logoBox!.width,
        'логотип не ссохся под пилюлей вдохновения',
      ).toBeGreaterThanOrEqual(40);

      const pill = header.getByRole('group', { name: 'Inspiration' });
      await expect(pill).toBeVisible();
      const pillBox = await pill.boundingBox();
      expect(pillBox, 'пилюля вдохновения имеет геометрию').not.toBeNull();
      expect(
        intersects(logoBox!, pillBox!),
        `логотип ${JSON.stringify(logoBox)} перекрывает пилюлю ${JSON.stringify(pillBox)}`,
      ).toBe(false);

      // Ни одна кнопка шапки (включая действия и степперы вдохновения) не
      // наезжает на логотип: при нехватке места действия переносятся вниз.
      const controls = header.locator('button:visible');
      const count = await controls.count();
      expect(count, 'в шапке есть действия').toBeGreaterThan(0);
      for (let i = 0; i < count; i += 1) {
        const button = controls.nth(i);
        const box = await button.boundingBox();
        if (!box) continue;
        const name =
          (await button.getAttribute('aria-label')) ??
          (await button.textContent())?.trim() ??
          `#${i}`;
        expect(
          intersects(logoBox!, box),
          `логотип перекрывает кнопку «${name}» (${JSON.stringify(box)})`,
        ).toBe(false);
      }
    },
  );
});

/**
 * ─── LANDMARK: DND TABLET ─────────────────────────────────────────────────
 * Полоса 768..1299px — та, где у листов жили вёрстко-баги (двухрядная шапка,
 * «уезжание» меню при масштабе). Сценарий листа принадлежит игре, поэтому
 * эталоны планшета лежат здесь, а не в host-проекте `tablet`.
 */
test.describe('лист D&D — планшет', { tag: '@plugin:dnd5e' }, () => {
  test(
    'tablet 1024x768: верх листа и компактный вид в одну колонку (en)',
    { tag: '@tablet' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expect(
        page.getByRole('heading', { name: 'Seraphina Vael' }),
      ).toBeVisible();
      // На планшете имя и подзаголовок остаются в шапке (UI-45).
      await expect(
        page
          .getByTestId('app-header')
          .getByText('Lvl 7 Elf Wizard | Sage', { exact: true }),
      ).toBeVisible();
      const header = page.locator('header.app-header');
      expect(
        Math.round((await header.boundingBox())!.height),
        'шапка листа на планшете — одна строка',
      ).toBeLessThan(100);
      await expectNoHorizontalOverflow(page);

      /*
        UI-34: на 768–1299 верхняя строка — колонка, и `md:max-w-xl` оставлял
        «Прогресс» шириной 576 px с пустой правой половиной. Карточка обязана
        занимать ту же ширину, что и соседние «Дары»/«Информация».
      */
      const topRow = page.locator('.dnd-sheet .sheet-top-row');
      const topRowBox = await topRow.boundingBox();
      expect(topRowBox, 'верхняя строка листа имеет геометрию').not.toBeNull();
      for (const section of [
        '#progression-section',
        '#divine-boons-section',
        '#character-info-card',
      ]) {
        const box = await page
          .locator(section + ':visible')
          .first()
          .boundingBox();
        expect(box, `${section}: геометрия`).not.toBeNull();
        expect(
          box!.width,
          `${section}: на планшете занимает ширину верхней строки`,
        ).toBeGreaterThanOrEqual(topRowBox!.width - 4);
        expect(
          Math.abs(box!.x - topRowBox!.x),
          `${section}: выровнена по левому краю строки`,
        ).toBeLessThanOrEqual(2);
      }
      await expectNoBrokenWords(
        page,
        '#character-info-card',
        'D&D «Информация» на планшете 1024 (en)',
      );
      await expectNoBrokenWords(
        page,
        '#progression-section',
        'D&D «Прогресс» на планшете 1024 (en)',
      );
      await screenshotPage(page, 'sheet-dnd-tablet-top-en.png');

      await page
        .getByTestId('app-header')
        .getByRole('button', { name: 'Switch to Compact View', exact: true })
        .click();
      await expect(page.locator('.dnd-sheet.is-compact')).toHaveCount(1);
      // Компакт не включает телефонную подачу: рейла и закреплённой полосы
      // характеристик нет, зато все секции идут одной колонкой.
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.getByTestId('compact-stats-bar')).toHaveCount(0);
      const columns = await page
        .locator('.dnd-sheet .sheet-main-grid')
        .evaluate(
          (element) =>
            getComputedStyle(element)
              .gridTemplateColumns.split(' ')
              .filter(Boolean).length,
        );
      expect(columns, 'компактный вид на планшете — одна колонка').toBe(1);

      // В компактной колонке «Прогресс» тоже во всю ширину строки (UI-34).
      const compactTopRow = await page
        .locator('.dnd-sheet .sheet-top-row')
        .boundingBox();
      const compactProgression = await page
        .locator('#progression-section:visible')
        .first()
        .boundingBox();
      expect(
        compactTopRow,
        'компактная верхняя строка: геометрия',
      ).not.toBeNull();
      expect(
        compactProgression,
        'компактный «Прогресс»: геометрия',
      ).not.toBeNull();
      expect(
        compactProgression!.width,
        'в компакте «Прогресс» занимает всю ширину верхней строки',
      ).toBeGreaterThanOrEqual(compactTopRow!.width - 4);

      // Подводим карточку инвентаря к верху: эталон не зависит от скролла.
      await page.evaluate(() => {
        const main = document.querySelector('main');
        const card = document.getElementById('inventory-box');
        if (!main || !card) return;
        const top =
          card.getBoundingClientRect().top -
          main.getBoundingClientRect().top +
          main.scrollTop;
        main.scrollTo({ top });
      });
      await waitForScrollSettled(page);
      await expect(page.locator('#inventory-box:visible')).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      await screenshotPage(page, 'sheet-dnd-tablet-compact-en.png');
    },
  );
});

/**
 * T2: Forum в титуле/заголовках и крупных числах, но не в лейблах.
 * Проверяем и `.font-headline`, и `.text-2xl`: если селектор сузили или
 * правило потерялось, тест падает до сравнения снимков.
 */
test.describe('лист D&D — планшет, портрет', { tag: '@plugin:dnd5e' }, () => {
  test(
    'tablet 820x1180: «Информация» и «Прогресс» (ru) — две колонки и целые слова',
    { tag: '@tablet' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 820, height: 1180 });
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      const info = page.locator('#character-info-card:visible').first();
      const progression = page.locator('#progression-section:visible').first();
      await expectNoBrokenWords(
        page,
        '#character-info-card',
        'D&D «Информация» 820×1180 (ru)',
      );
      await expectNoBrokenWords(
        page,
        '#progression-section',
        'D&D «Прогресс» 820×1180 (ru)',
      );
      await info.scrollIntoViewIfNeeded();
      await waitForScrollSettled(page);
      await screenshotElement(info, 'sheet-dnd-info-tablet-ru.png');
      await progression.scrollIntoViewIfNeeded();
      await waitForScrollSettled(page);
      await screenshotElement(
        progression,
        'sheet-dnd-progression-tablet-ru.png',
      );
    },
  );
});

test.describe('лист D&D — шрифт темы', { tag: '@plugin:dnd5e' }, () => {
  const numberFamily = (page: import('@playwright/test').Page) =>
    page
      .locator('.text-2xl')
      .first()
      .evaluate((element) => getComputedStyle(element).fontFamily);

  test(
    'desktop: Forum в en и ru',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));
      await expectThemeFont(page, 'dhforum');
      expect((await numberFamily(page)).toLowerCase()).toContain('dhforum');

      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));
      const { cyrillicLoaded } = await expectThemeFont(page, 'dhforum');
      expect(cyrillicLoaded, 'кириллическое подмножество загружено').toBe(true);
      expect((await numberFamily(page)).toLowerCase()).toContain('dhforum');
      await expectNoRawI18nKeys(page, 'лист D&D: шрифт (ru)');
    },
  );

  test(
    'mobile: Forum в заголовках',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));
      await expectThemeFont(page, 'dhforum');
    },
  );
});

/**
 * ─── LANDMARK: VIEW QUICK ACTIONS AND ADD ──────────────────────────────────
 * Просмотр остаётся рабочим: HP± и ресурсы пишут сразу, Add-кнопки видны и
 * включают единую правку, а пустой Add не уходит в лист. Сценарии
 * функциональные, без новых эталонов, и работают на временном листе.
 */
test.describe(
  'лист D&D — действия в просмотре',
  { tag: '@plugin:dnd5e' },
  () => {
    test(
      'Add experience в просмотре: поле и кнопка пишут опыт и уровень сразу',
      { tag: '@desktop' },
      async ({ page, context }) => {
        const id = await openFreshDndSheet(page, context, 'dnd-exp');
        await expectViewMode(page);

        const progression = page
          .locator('#progression-section:visible')
          .first();
        const field = progression.getByRole('spinbutton', {
          name: 'EXP to add',
        });
        await expect(field).toHaveValue('0');
        const add = progression.getByRole('button', {
          name: 'Add experience',
          exact: true,
        });
        await expect(add, 'при нуле кнопка выключена').toBeDisabled();

        await field.fill('11000');
        await expect(add).toBeEnabled();
        const saved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await add.click();
        await saved;

        // 23 000 + 11 000 = 34 000 XP → 8 уровень.
        await expect
          .poll(async () => (await readCharacter(page, id))?.experiencePoints)
          .toBe(34000);
        await expect
          .poll(async () => (await readCharacter(page, id))?.level)
          .toBe(8);
        await expect(field).toHaveValue('0');
      },
    );

    test(
      'Add Companion в просмотре: пустой отбрасывается, заполненный сохраняется',
      { tag: '@desktop' },
      async ({ page, context }) => {
        const id = await openFreshDndSheet(page, context, 'dnd-companion');
        await expectViewMode(page);

        const companions = page.locator('#companions-section:visible').first();
        const add = companions.getByRole('button', {
          name: 'Add Companion',
          exact: true,
        });
        await expect(add, 'Add Companion видна в просмотре').toBeVisible();

        const puts: string[] = [];
        page.on('request', (request) => {
          if (
            request.method() === 'PUT' &&
            request.url().includes(`/api/characters/${id}`)
          ) {
            puts.push(request.postData() ?? '');
          }
        });

        // Пустой Add: клик включает правку и добавляет пустого компаньона в
        // черновик, но в лист он не уходит.
        await add.click();
        await expect(editModeToggle(page)).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(companions.getByPlaceholder('Companion name')).toHaveCount(
          2,
        );
        const newName = companions.getByPlaceholder('Companion name').last();
        await expect(newName).toHaveValue('');
        await page.waitForTimeout(300);
        expect(puts, 'пустой компаньон не отправляет PUT').toHaveLength(0);
        expect((await readCharacter(page, id))?.companions ?? []).toHaveLength(
          1,
        );

        // «Готово» без правки: диалога нет, пустой компаньон исчезает.
        await leaveEditMode(page, 'save');
        await expect(editModeToggle(page)).toHaveAttribute(
          'aria-pressed',
          'false',
        );
        await expect(companions.getByPlaceholder('Companion name')).toHaveCount(
          0,
        );
        expect((await readCharacter(page, id))?.companions ?? []).toHaveLength(
          1,
        );

        // Add + имя + «Готово» → диалог → «Сохранить».
        await add.click();
        const filledName = companions.getByPlaceholder('Companion name').last();
        await filledName.fill('Misty');
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () =>
            ((await readCharacter(page, id))?.companions ?? []).map(
              (companion: { name: string }) => companion.name,
            ),
          )
          .toContain('Misty');
        await expect(companions.getByText('Misty')).toBeVisible();

        // Отмена при выходе: заполненный, но не сохранённый компаньон исчезает.
        await add.click();
        const tempName = companions.getByPlaceholder('Companion name').last();
        await tempName.fill('Temp Familiar');
        await leaveEditMode(page, 'discard');
        await expect(companions.getByText('Temp Familiar')).toHaveCount(0);
        expect(
          ((await readCharacter(page, id))?.companions ?? []).map(
            (companion: { name: string }) => companion.name,
          ),
        ).toEqual(['Ember', 'Misty']);
      },
    );

    test(
      'HP±, ресурсы и Add attack/spell/ally в просмотре (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        const id = await openFreshDndSheet(page, context, 'dnd-actions');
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

        // HP± в просмотре пишет сразу.
        const hpCard = page.locator('#hit-points-card:visible').first();
        const delta = hpCard.getByPlaceholder('+/-');
        const beforeHp = (await readCharacter(page, id))?.hitPoints?.current;
        expect(beforeHp, 'в фикстуре есть текущее здоровье').toBe(38);

        await delta.fill('3');
        const damaged = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await hpCard
          .getByRole('button', { name: 'Damage', exact: true })
          .click();
        await damaged;
        await expect
          .poll(async () => (await readCharacter(page, id))?.hitPoints?.current)
          .toBe(35);

        await delta.fill('3');
        const healed = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await hpCard.getByRole('button', { name: 'Heal', exact: true }).click();
        await healed;
        await expect
          .poll(async () => (await readCharacter(page, id))?.hitPoints?.current)
          .toBe(38);

        // Ресурс «Portent» (2 / 2): «−» и «+» пишут сразу.
        const portentRow = page
          .locator('#combat-resources-card')
          .getByText('Portent', { exact: true })
          .locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
        await expect(portentRow).toContainText('2 / 2');
        const resButtons = portentRow.getByRole('button');
        await expect(resButtons).toHaveCount(3);

        const spent = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await resButtons.nth(1).click();
        await spent;
        await expect(portentRow).toContainText('1 / 2');
        await expect
          .poll(async () =>
            ((await readCharacter(page, id))?.combatResources ?? []).find(
              (resource: { description: string }) =>
                resource.description === 'Portent',
            ),
          )
          .toMatchObject({ current: 1, max: 2 });

        const restored = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await resButtons.nth(2).click();
        await restored;
        await expect(portentRow).toContainText('2 / 2');

        // Add Attack в просмотре: пустая строка не сохраняется.
        const attacks = page
          .locator('#attacks-and-spellcasting-box:visible')
          .first();
        const addAttack = attacks.getByRole('button', {
          name: 'Add Attack',
          exact: true,
        });
        await expect(addAttack, 'Add Attack видна в просмотре').toBeVisible();
        const putsBeforeAttack = puts.length;
        await addAttack.click();
        await expect(editModeToggle(page)).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(attacks.getByPlaceholder('New Attack')).toHaveCount(3);
        await expect(attacks.getByPlaceholder('New Attack').last()).toHaveValue(
          '',
        );
        await page.waitForTimeout(300);
        expect(puts.length, 'пустой Add Attack не отправляет PUT').toBe(
          putsBeforeAttack,
        );
        expect((await readCharacter(page, id))?.attacks ?? []).toHaveLength(2);

        await leaveEditMode(page, 'save');
        await expect(attacks.getByPlaceholder('New Attack')).toHaveCount(0);

        // Заполненный Add Attack сохраняется при blur.
        await addAttack.click();
        const newAttack = attacks.getByPlaceholder('New Attack').last();
        const attackSaved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await newAttack.fill('Spectral Bolt');
        await newAttack.blur();
        await attackSaved;
        await expect
          .poll(async () =>
            ((await readCharacter(page, id))?.attacks ?? []).map(
              (attack: { name: string }) => attack.name,
            ),
          )
          .toContain('Spectral Bolt');
        await leaveEditMode(page, 'save');
        await expect(attacks.getByText('Spectral Bolt')).toBeVisible();

        // Add заклинания в просмотре: пустая строка не сохраняется.
        const spells = page.locator('#spells-section:visible').first();
        const cantrips = spells
          .locator('div.rounded-lg.border-2')
          .filter({ hasText: 'Cantrips' });
        await expect(cantrips).toHaveCount(1);
        const addSpell = cantrips.getByRole('button', {
          name: 'Add',
          exact: true,
        });
        await expect(
          addSpell,
          'Add заклинания видна в просмотре',
        ).toBeVisible();
        const putsBeforeSpell = puts.length;
        await addSpell.click();
        await expect(cantrips.locator('li input')).toHaveCount(1);
        await expect(cantrips.locator('li input').first()).toHaveValue('');
        await page.waitForTimeout(300);
        expect(puts.length, 'пустое заклинание не отправляет PUT').toBe(
          putsBeforeSpell,
        );
        expect((await readCharacter(page, id))?.spells ?? []).toHaveLength(6);

        await leaveEditMode(page, 'save');
        await expect(cantrips.locator('li input')).toHaveCount(0);

        // Заполненное заклинание сохраняется при blur.
        await addSpell.click();
        const newSpell = cantrips.locator('li input').first();
        const spellSaved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await newSpell.fill('Light');
        await newSpell.blur();
        await spellSaved;
        await expect
          .poll(async () =>
            ((await readCharacter(page, id))?.spells ?? []).map(
              (spell: { name: string }) => spell.name,
            ),
          )
          .toContain('Light');
        await leaveEditMode(page, 'save');
        await expect(cantrips.getByText('Light')).toBeVisible();

        // Add союзника в просмотре: пустая строка не сохраняется.
        const narrative = page.locator('#narrative-section:visible').first();
        const treasure = page
          .locator('#narrative-treasure-card:visible')
          .first();
        const addAlly = treasure.getByRole('button', {
          name: 'Add',
          exact: true,
        });
        await expect(addAlly, 'Add союзника видна в просмотре').toBeVisible();
        const putsBeforeAlly = puts.length;
        await addAlly.click();
        await expect(treasure.getByLabel('Name')).toHaveCount(2);
        await expect(treasure.getByLabel('Name').last()).toHaveValue('');
        await page.waitForTimeout(300);
        expect(puts.length, 'пустой союзник не отправляет PUT').toBe(
          putsBeforeAlly,
        );
        expect(
          ((await readCharacter(page, id))?.allies ?? []).length,
          'союзники не изменились',
        ).toBe(1);

        await leaveEditMode(page, 'save');
        await expect(treasure.getByLabel('Name')).toHaveCount(0);

        // Заполненный союзник сохраняется при blur.
        await addAlly.click();
        const newAlly = treasure.getByLabel('Name').last();
        const allySaved = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await newAlly.fill('Test Ally');
        await newAlly.blur();
        await allySaved;
        await expect
          .poll(async () =>
            ((await readCharacter(page, id))?.allies ?? []).map(
              (ally: { name: string }) => ally.name,
            ),
          )
          .toContain('Test Ally');
        await leaveEditMode(page, 'save');
        await expect(narrative.getByText('Test Ally')).toBeVisible();
      },
    );
  },
);
