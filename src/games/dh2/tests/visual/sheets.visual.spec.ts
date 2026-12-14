import { expect, test } from '@playwright/test';

import {
  expectInputValue,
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
      await screenshotElement(
        page.locator('#skills-talents-panel:visible').first(),
        'sheet-dh2-talents-en.png',
      );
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
      await screenshotElement(
        page.locator('#info-section:visible').first(),
        'sheet-dh2-info-ru.png',
      );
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
        await screenshotElement(skills, 'sheet-dh2-edit-skills-ru.png');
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
        await screenshotPage(
          page,
          'sheet-dh2-mobile-edit-characteristics-en.png',
        );

        await openMobileSection(page, 'Skills', 'skills-section');
        // На мобильном навыки и таланты — один блок `#skills-talents-content`.
        const skills = page.locator('#skills-talents-content:visible').first();
        await expect(skills.locator('input').first()).toBeVisible();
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
