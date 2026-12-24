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
import { expectAddButtonStandard } from '../../../../../tests/visual/sheet-ui-standard';
import { expectStepperStandard, expectTouchTargets } from './touch-targets';

/**
 * Режим редактирования D&D 5e: проверяем не только то, что кнопка Edit
 * существует, но и то, что поля открываются ЗАПОЛНЕННЫМИ данными персонажа.
 *
 * Вход в правку один — тумблер в шапке/рее; поля всех секций открываются
 * сразу, поэтому клик по тумблеру сам по себе в API ничего не отправляет.
 */

/** Лист по id из API (владелец — сессия страницы). */
async function readCharacter(page: Page, id: string) {
  return (await fetchCharacters(page)).find((character) => character.id === id);
}

/**
 * Временный лист на отдельном аккаунте: копия богатой фикстуры, чтобы
 * сценарии с реальной записью не меняли общий лист воркера и его эталоны.
 */
async function openFreshDndSheet(
  page: Page,
  context: BrowserContext,
  prefix: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const payload = await seededCharacterPayload('dnd');
  await prepare(context, { authenticated: false, theme: 'light' });
  const account = await registerAccount(page, prefix, 'DND QA');
  const id = await createCharacterViaApi(page, {
    ...payload,
    name: `QA ${prefix}`,
    ...overrides,
  });
  await signInViaUI(page, account);
  await openApp(page, sheetPath(id));
  return id;
}

test.describe('редактирование D&D', { tag: '@plugin:dnd5e' }, () => {
  test(
    'desktop: прогрессия, инфо, статы, спасброски, навыки (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      // Высокий вьюпорт, чтобы элементные скриншоты длинных карточек
      // (статы, навыки, характеристики DH) снимались целиком.
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      // Один вход в правку открывает поля всех секций сразу.
      await startEditing(page);

      const progression = page.locator('#progression-section:visible').first();
      // UI-51/DQ-X2: в правке поле «EXP to add» и кнопка «Add experience».
      await expect(
        progression.getByText('EXP to add', { exact: true }),
      ).toBeVisible();
      await expect(
        progression.getByRole('spinbutton', { name: 'EXP to add' }),
      ).toBeVisible();
      await expect(
        progression.getByRole('button', {
          name: 'Add experience',
          exact: true,
        }),
      ).toBeVisible();
      await screenshotElement(progression, 'sheet-dnd-edit-progression-en.png');

      const info = page.locator('#character-info-card:visible').first();
      // Имя персонажа редактируется в той же карточке (регрессия: поля не было).
      await expectInputValue(info, 'Seraphina Vael');
      // UI-49: раса из списка `DND_RACES` выбрана в правке, а не пустая.
      await expect(info.getByRole('combobox', { name: 'Race' })).toContainText(
        'Elf',
      );
      await screenshotElement(info, 'sheet-dnd-edit-info-en.png');

      // Характеристики: 6 числовых полей с примерными значениями.
      const stats = page.locator('#stats-card:visible').first();
      const statInputs = stats.locator('input[type="number"]');
      await expect(statInputs).toHaveCount(6);
      await expect(statInputs.nth(0)).toHaveValue('8');
      await expect(statInputs.nth(3)).toHaveValue('18');
      await screenshotElement(stats, 'sheet-dnd-edit-stats-en.png');

      const saves = page.locator('#saving-throws-card:visible').first();
      await expect(saves.locator('input[type="number"]')).toHaveCount(6);
      await expect(saves.locator('input[type="number"]').first()).toHaveValue(
        '',
      );
      await screenshotElement(saves, 'sheet-dnd-edit-saves-en.png');

      // Навыки: поля ручных модификаторов (у Arcana +2, у History +1).
      const skills = page.locator('#skills-card:visible').first();
      await expect(skills.locator('input[type="number"]').nth(2)).toHaveValue(
        '2',
      );
      await expect(skills.locator('input[type="number"]').nth(5)).toHaveValue(
        '1',
      );
      await screenshotElement(skills, 'sheet-dnd-edit-skills-en.png');
    },
  );

  test(
    'desktop: раса вне списка (старый/импортированный лист) не теряется в правке',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await openFreshDndSheet(page, context, 'dnd-race', {
        race: 'High Elf',
      });
      await startEditing(page);

      const info = page.locator('#character-info-card:visible').first();
      const race = info.getByRole('combobox', { name: 'Race' });
      await expect(
        race,
        'значение вне DND_RACES показано пунктом-значением, а не пустотой',
      ).toContainText('High Elf');
      await race.click();
      await expect(
        page.getByRole('option', { name: 'High Elf', exact: true }),
      ).toBeVisible();
    },
  );

  test(
    'desktop: бой, атаки, инвентарь, настройка (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await startEditing(page);

      const combat = page.locator('#hit-points-card:visible').first();
      await expect(combat.locator('input[type="number"]').first()).toHaveValue(
        '45',
      );
      await screenshotElement(combat, 'sheet-dnd-edit-combat-en.png');

      // Боевые характеристики: AC, бонус инициативы (Alert +3), скорость.
      const combatStats = page.locator('#combat-stats-card:visible').first();
      await expect(
        combatStats.locator('input[type="number"]').nth(1),
      ).toHaveValue('3');

      const attacks = page
        .locator('#attacks-and-spellcasting-box:visible')
        .first();
      await expectInputValue(attacks, 'Fire Bolt');
      // UI-50: у блока атак свой заголовок, общий — только у карточки.
      await expect(
        attacks.getByText('Attack & Spellcasting', { exact: true }),
      ).toHaveCount(1);
      await expect(attacks.getByText('Attacks', { exact: true })).toBeVisible();
      await expect(attacks.getByText('Damage Type').first()).toBeVisible();

      // UI-54: в строке атаки селект характеристики показывает короткую
      // подпись (Int/Dex), полное имя — в title и в списке опций.
      const abilitySelects = attacks.getByRole('combobox', {
        name: 'Ability',
      });
      await expect(abilitySelects).toHaveCount(3);
      await expect(abilitySelects.nth(1)).toHaveText('Int');
      await expect(abilitySelects.nth(1)).toHaveAttribute(
        'title',
        'Intelligence',
      );
      await expect(abilitySelects.nth(2)).toHaveText('Dex');
      await expect(abilitySelects.nth(2)).toHaveAttribute('title', 'Dexterity');
      await screenshotElement(attacks, 'sheet-dnd-edit-attacks-en.png');

      // В раскрытом списке — полные названия характеристик.
      await abilitySelects.nth(1).click();
      await expect(
        page.getByRole('option', { name: 'Intelligence', exact: true }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);

      // Инвентарь: деньги и предметы (Spellbook и т.д.) редактируются сразу.
      const inventory = page.locator('#inventory-box:visible').first();
      await expect(inventory.locator('input[type="number"]')).toHaveCount(5);
      await expectInputValue(inventory, 'Spellbook');
      await expect(
        inventory.locator('input[type="number"]').nth(3),
      ).toHaveValue('245');
      await screenshotElement(inventory, 'sheet-dnd-edit-inventory-en.png');

      const attunement = page.locator('#attunement-card:visible').first();
      await expectInputValue(attunement, 'Cloak of Protection');
      await screenshotElement(attunement, 'sheet-dnd-edit-attunement-en.png');
    },
  );

  test(
    'desktop: заклинания, спутники, нарратив (en)',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await startEditing(page);

      const spells = page.locator('#spells-section:visible').first();
      await expectInputValue(spells, 'Shield');
      await expect(
        spells.getByRole('checkbox', { name: 'Prepared' }).first(),
      ).toBeVisible();
      await screenshotElement(spells, 'sheet-dnd-edit-spells-en.png');

      const companions = page.locator('#companions-section:visible').first();
      await expectInputValue(companions, 'Ember');
      await screenshotElement(companions, 'sheet-dnd-edit-companions-en.png');

      const narrative = page.locator('#narrative-section:visible').first();
      await expectInputValue(
        narrative,
        'I quote obscure texts at every opportunity.',
      );
      // Сокровища/символ/союзники — отдельная карточка, редактируемая в том же
      // режиме.
      const treasure = page.locator('#narrative-treasure-card:visible').first();
      await expect(treasure.locator('textarea').first()).toHaveValue(
        'Scepter of the Nameless Star (not sold)',
      );
      await screenshotElement(narrative, 'sheet-dnd-edit-narrative-en.png');
    },
  );

  test(
    'mobile: статы, навыки, инвентарь (en)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      // Один тумблер в рейле открывает правку; плашка статов сразу с полями.
      await startEditing(page);
      const statsBar = page.getByTestId('compact-stats-bar');
      await expect(statsBar.locator('input[type="number"]')).toHaveCount(6);
      // UI-51/DQ-X2: в мобильной правке поле и кнопка опыта на месте.
      const mobileProgression = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        mobileProgression.getByRole('spinbutton', { name: 'EXP to add' }),
      ).toBeVisible();
      await expect(
        mobileProgression.getByRole('button', {
          name: 'Add experience',
          exact: true,
        }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-edit-stats-en.png');

      await openMobileSection(page, 'Ability Scores', 'stats-section');
      // Черновик чистый: смена секции не поднимает диалог.
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      const skills = page.locator('#skills-card:visible').first();
      await expect(skills.locator('input[type="number"]').nth(2)).toHaveValue(
        '2',
      );
      await screenshotPage(page, 'sheet-dnd-mobile-edit-skills-en.png');

      await openMobileSection(
        page,
        'Inventory & Attunement',
        'inventory-section',
      );
      const inventory = page.locator('#inventory-box:visible').first();
      await expect(inventory.locator('input[type="number"]')).toHaveCount(5);
      await expectInputValue(inventory, 'Spellbook');
      await screenshotPage(page, 'sheet-dnd-mobile-edit-inventory-en.png');
    },
  );

  test(
    'mobile: тач-цели листа ≥40×40 (просмотр и правка, все секции)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await openFreshDndSheet(page, context, 'dnd-touch');
      const sheet = page.locator('.dnd-sheet').first();
      const sections = [
        ['Ability Scores', 'stats-section'],
        ['Combat Stats', 'combat-section'],
        ['Inventory & Attunement', 'inventory-section'],
        ['Spells', 'spells-section'],
        ['Companions', 'companions-section'],
      ] as const;
      // В этих секциях есть счётчики «−/+»; минимум кнопок — защита от
      // «пустой» проверки стандарта (он одинаков в просмотре и правке).
      const stepperMin: Partial<Record<(typeof sections)[number][1], number>> =
        {
          'combat-section': 12,
          'spells-section': 18,
        };

      await expectViewMode(page);
      await expectTouchTargets(sheet, 'просмотр — «Информация»');
      for (const [label, sectionId] of sections) {
        await openMobileSection(page, label, sectionId);
        await expectTouchTargets(sheet, `просмотр — «${label}»`);
        const minControls = stepperMin[sectionId];
        if (minControls) {
          await expectStepperStandard(sheet, `просмотр — «${label}»`, 40, {
            minControls,
          });
        }
      }

      await startEditing(page);
      await openMobileSection(page, 'Info', 'info-section');
      await expectTouchTargets(sheet, 'правка — «Информация»');
      for (const [label, sectionId] of sections) {
        await openMobileSection(page, label, sectionId);
        await expectTouchTargets(sheet, `правка — «${label}»`);
        const minControls = stepperMin[sectionId];
        if (minControls) {
          await expectStepperStandard(sheet, `правка — «${label}»`, 40, {
            minControls,
          });
        }
      }

      // Ветка мультикласса рендерится только после включения тумблера:
      // её селект, поле уровня и удаление ветки тоже обязаны быть 40×40.
      await openMobileSection(page, 'Info', 'info-section');
      await sheet.getByRole('checkbox', { name: 'Multiclass' }).click();
      const addClass = sheet.getByRole('button', {
        name: 'Add Class',
        exact: true,
      });
      await expectAddButtonStandard(
        addClass,
        'edit',
        'D&D: «Add Class» (mobile, правка)',
      );
      await addClass.click();
      await expectTouchTargets(sheet, 'правка — мультикласс');
    },
  );
});

/**
 * ─── LANDMARK: AUTOSAVE AND EXIT DIALOG ───────────────────────────────────
 * Ввод в управляемом поле уходит PUT по паузе автосохранения; выход с
 * неотправленным черновиком спрашивает «Сохранить / Не сохранять / Остаться».
 * Эталонов у сценариев нет — проверки ассертами на временном листе.
 */
test.describe(
  'единый режим правки D&D: сохранение и диалог',
  { tag: '@plugin:dnd5e' },
  () => {
    test(
      'desktop: автосохранение по паузе и диалог выхода (en)',
      { tag: '@desktop' },
      async ({ page, context }) => {
        const id = await openFreshDndSheet(page, context, 'dnd-dialog');
        await expectViewMode(page);
        await startEditing(page);

        const progression = page
          .locator('#progression-section:visible')
          .first();
        const xp = progression.getByRole('textbox');
        await expect(xp).toHaveValue('23000');
        const toggle = editModeToggle(page);

        // Пауза автосохранения отправляет PUT без blur.
        const savedByPause = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/characters/${id}`) &&
            response.request().method() === 'PUT' &&
            response.status() === 200,
        );
        await xp.fill('23100');
        await savedByPause;
        await expect
          .poll(async () => (await readCharacter(page, id))?.experiencePoints)
          .toBe(23100);

        // «Остаться»: заполнить поле и сразу нажать «Готово».
        await xp.fill('23200');
        await toggle.click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('Unsaved Changes');
        await dialog
          .getByRole('button', { name: 'Cancel', exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await expect(xp).toHaveValue('23200');

        // «Остаться» оставляет черновик: выходим с сохранением — 23200.
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () => (await readCharacter(page, id))?.experiencePoints)
          .toBe(23200);

        // «Не сохранять»: новое значение не уходит на сервер и откатывается.
        await startEditing(page);
        const xpDiscard = page
          .locator('#progression-section:visible')
          .first()
          .getByRole('textbox');
        await xpDiscard.fill('23300');
        await leaveEditMode(page, 'discard');
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await openApp(page, sheetPath(id));
        await expect(
          page.locator('#progression-section:visible').first(),
        ).toContainText('23200');
        expect((await readCharacter(page, id))?.experiencePoints).toBe(23200);

        // «Сохранить»: значение уходит PUT и переживает reload.
        await startEditing(page);
        const xpAgain = page
          .locator('#progression-section:visible')
          .first()
          .getByRole('textbox');
        await xpAgain.fill('23400');
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () => (await readCharacter(page, id))?.experiencePoints)
          .toBe(23400);
        await openApp(page, sheetPath(id));
        await expect(
          page.locator('#progression-section:visible').first(),
        ).toContainText('23400');
      },
    );

    test(
      'mobile: диалог при смене секции — «Остаться» и «Не сохранять» (en)',
      { tag: '@mobile' },
      async ({ page, context }) => {
        await prepare(context);
        const id = gameCharacterId('dnd');
        await openApp(page, sheetPath(id));
        await expectViewMode(page);
        await startEditing(page);
        const toggle = editModeToggle(page);

        const statsBar = page.getByTestId('compact-stats-bar');
        const strength = statsBar.locator('input[type="number"]').first();
        await expect(strength).toHaveValue('8');

        const puts: string[] = [];
        page.on('request', (request) => {
          if (
            request.method() === 'PUT' &&
            request.url().includes(`/api/characters/${id}`)
          ) {
            puts.push(request.postData() ?? '');
          }
        });

        // Тап по рейлу без размытия поля проверяет именно гейт dirty, а не
        // focusout-досыл черновика.
        const railStats = page.locator(
          'nav button[data-section-id="stats-section"]',
        );
        const tapRail = async () => {
          await railStats.evaluate((element) =>
            (element as HTMLElement).click(),
          );
        };

        await strength.fill('9');
        await tapRail();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('Unsaved Changes');
        await dialog
          .getByRole('button', { name: 'Cancel', exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');

        // «Остаться» оставляет черновик: выходим с сохранением — 9 на сервере.
        await leaveEditMode(page, 'save');
        await expect
          .poll(async () => {
            const [saved] = await fetchCharacters(page);
            return saved?.stats?.strength;
          })
          .toBe(9);

        // «Не сохранять»: навигация продолжается, правка остаётся открытой,
        // новое значение откатывается к серверному (9).
        puts.length = 0;
        await startEditing(page);
        const strengthAgain = page
          .getByTestId('compact-stats-bar')
          .locator('input[type="number"]')
          .first();
        await strengthAgain.fill('10');
        await tapRail();
        await expect(dialog).toBeVisible();
        await dialog
          .getByRole('button', { name: 'Discard Changes', exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await expect(strengthAgain).toHaveValue('9');
        expect(puts, '«Не сохранять» не отправляет PUT').toHaveLength(0);
        const [character] = await fetchCharacters(page);
        expect(character?.stats?.strength).toBe(9);

        await leaveEditMode(page, 'save');
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      },
    );
  },
);
