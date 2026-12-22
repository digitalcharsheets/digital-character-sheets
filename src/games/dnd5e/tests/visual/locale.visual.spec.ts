import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  createCharacterViaApi,
  editModeToggle,
  expectInputValue,
  expectViewMode,
  gameCharacterId,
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

/** Значение целиком помещается в бокс и не переносится на вторую строку. */
async function expectNotClipped(locator: Locator, label: string) {
  const metrics = await locator.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    lines: element.getClientRects().length,
  }));
  expect(
    metrics.scrollWidth,
    `${label}: содержимое шире бокса (${metrics.scrollWidth} > ${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.lines, `${label}: значение перенесено`).toBe(1);
}

/** Класс в карточке «Прогресс» на телефоне: значение и селект. */
async function expectMobileProgressionClass(
  page: Page,
  className: string,
  options: { editing: boolean },
) {
  const progression = page.locator('#progression-section:visible').first();
  await expect(progression).toBeVisible();
  if (options.editing) {
    const trigger = progression.getByRole('combobox', { name: 'Класс' });
    await expect(trigger).toContainText(className);
    const box = await trigger.boundingBox();
    expect(box, 'селект класса имеет геометрию').not.toBeNull();
    expect(
      box!.width,
      'селект класса занимает всю ширину строки',
    ).toBeGreaterThanOrEqual(200);
    await expectNotClipped(
      trigger.locator('span').first(),
      `селект класса «${className}»`,
    );
    return;
  }
  const value = progression.getByText(className, { exact: true });
  await expect(value).toBeVisible();
  await expectNotClipped(value, `значение класса «${className}»`);
}

/**
 * Русская локаль — не полное зеркало EN, а выборка по матрице.
 *
 * EN-покрытие остаётся полным в sheets/editing. Здесь — только то, где
 * длинные русские строки реально ломают плотные сетки: верх листа, основные
 * секции чтения, несколько edit-секций и мобильные экраны. Остальные секции
 * остаются под функциональными проверками и EN-эталонами.
 */

test.describe('D&D — русская локаль', { tag: '@plugin:dnd5e' }, () => {
  test(
    'desktop: чтение ключевых секций',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Редактировать',
      );

      await expect(
        page.getByText('Характеристики', { exact: true }).first(),
      ).toBeVisible();
      await expect(
        page.getByText('Навыки', { exact: true }).first(),
      ).toBeVisible();
      // UI-49: раса из списка `DND_RACES` показывается переводом «Эльф».
      await expect(
        page
          .locator('#character-info-card:visible')
          .first()
          .getByText('Эльф', { exact: true }),
      ).toBeVisible();
      // UI-53: имя в Character Info не обрезано и раскрывается в title.
      const ruName = page
        .locator('#character-info-card:visible')
        .first()
        .getByText('Seraphina Vael', { exact: true });
      await expect(ruName).toHaveAttribute('title', 'Seraphina Vael');
      expect(
        await ruName.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
        'имя в Character Info не обрезано (RU)',
      ).toBe(true);
      // UI-51/DQ-X2: «Опыт к начислению» + поле + «Добавить опыт» в просмотре.
      const ruProgression = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        ruProgression.getByText('Опыт к начислению', { exact: true }),
      ).toBeVisible();
      await expect(
        ruProgression.getByRole('spinbutton', { name: 'Опыт к начислению' }),
      ).toBeVisible();
      await expect(
        ruProgression.getByRole('button', {
          name: 'Добавить опыт',
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        ruProgression.getByText('ОП до следующего', { exact: true }),
      ).toHaveCount(0);
      await screenshotPage(page, 'sheet-dnd-top-ru.png');

      for (const [name, selector] of [
        ['sheet-dnd-info-ru.png', '#character-info-card'],
        ['sheet-dnd-stats-ru.png', '#stats-card'],
        ['sheet-dnd-saves-ru.png', '#saving-throws-card'],
        ['sheet-dnd-skills-ru.png', '#skills-card'],
        ['sheet-dnd-combat-ru.png', '#hit-points-card'],
        ['sheet-dnd-attacks-ru.png', '#attacks-and-spellcasting-box'],
        ['sheet-dnd-inventory-ru.png', '#inventory-box'],
        ['sheet-dnd-spells-ru.png', '#spells-section'],
      ] as const) {
        await screenshotElement(
          page.locator(selector + ':visible').first(),
          name,
        );
      }

      /*
        UI-46: длинные RU-подписи атак и заклинаний не влезали в 12-колоночную
        сетку и накладывались друг на друга. В таблице — короткие подписи,
        полные имена доступны через `title`; значения строки выровнены.
      */
      const attacks = page
        .locator('#attacks-and-spellcasting-box:visible')
        .first();
      // UI-50: в карточке один общий заголовок и отдельный «Атаки».
      await expect(
        attacks.getByText('Атаки и заклинания', { exact: true }),
      ).toHaveCount(1);
      await expect(attacks.getByText('Атаки', { exact: true })).toBeVisible();
      for (const [short, full] of [
        ['Хар-ка', 'Характеристика'],
        ['Маст.', 'Мастерство'],
        ['Класс', 'Класс заклинателя'],
        ['Бонус', 'Бонус атаки'],
        ['DC', 'Сложность спасброска от заклинания'],
      ] as const) {
        const label = attacks.getByText(short, { exact: true }).first();
        await expect(label, `подпись «${short}» видна`).toBeVisible();
        await expect(
          label,
          `у «${short}» полное имя в подсказке`,
        ).toHaveAttribute('title', full);
      }

      const headerGeometry = await attacks.evaluate((root) => {
        interface Box {
          left: number;
          right: number;
          top: number;
          bottom: number;
        }
        // Рамка самого текста, а не ячейки: переполнение подписи вылезает за
        // границы `label` и видно только по текстовому диапазону.
        const textBox = (el: Element): Box => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const rect = range.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          };
        };
        const labels = [...root.querySelectorAll('label[title]')];
        const boxes = labels.map(textBox);
        const overlaps: string[] = [];
        for (let i = 0; i < labels.length; i += 1) {
          for (let j = i + 1; j < labels.length; j += 1) {
            const a = boxes[i];
            const b = boxes[j];
            const sameRow = a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
            if (!sameRow) continue;
            const overlap =
              Math.min(a.right, b.right) - Math.max(a.left, b.left);
            if (overlap > 0.5) {
              overlaps.push(
                `${labels[i].textContent} × ${labels[j].textContent}: ${overlap.toFixed(1)} px`,
              );
            }
          }
        }

        // Значения одной строки (последний элемент ячейки под подписью) должны
        // стоять на одной высоте: иначе длинная подпись уводит число вниз.
        const rowValues = new Map<Element, number[]>();
        for (const label of labels) {
          const cell = label.closest('[class*="col-span-"]');
          const row = label.closest('.grid.grid-cols-12');
          const value = cell?.lastElementChild;
          if (!cell || !row || !value) continue;
          const list = rowValues.get(row) ?? [];
          list.push(textBox(value).top);
          rowValues.set(row, list);
        }
        const misaligned: number[] = [];
        for (const tops of rowValues.values()) {
          if (tops.length < 2) continue;
          misaligned.push(Math.max(...tops) - Math.min(...tops));
        }
        return { overlaps, misaligned };
      });
      expect(
        headerGeometry.overlaps,
        'RU-подписи атак/заклинаний накладываются друг на друга',
      ).toEqual([]);
      expect(
        headerGeometry.misaligned.filter((spread) => spread > 2),
        'значения строки уехали по вертикали из-за переноса подписи',
      ).toEqual([]);
    },
  );

  test(
    'desktop: редактирование ключевых секций',
    { tag: '@desktop' },
    async ({ page, context }) => {
      await page.setViewportSize({ width: 1920, height: 1600 });
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      // Один тумблер в шапке открывает правку всех секций.
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Готово',
      );

      const stats = page.locator('#stats-card:visible').first();
      await expect(stats.locator('input[type="number"]').nth(3)).toHaveValue(
        '18',
      );
      await screenshotElement(stats, 'sheet-dnd-edit-stats-ru.png');

      const skills = page.locator('#skills-card:visible').first();
      await screenshotElement(skills, 'sheet-dnd-edit-skills-ru.png');

      const inventory = page.locator('#inventory-box:visible').first();
      await expectInputValue(inventory, 'Spellbook');
      await screenshotElement(inventory, 'sheet-dnd-edit-inventory-ru.png');

      const spells = page.locator('#spells-section:visible').first();
      await expectInputValue(spells, 'Fireball');
      await screenshotElement(spells, 'sheet-dnd-edit-spells-ru.png');
    },
  );

  test(
    'mobile: чтение ключевых секций',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await expect(
        page
          .getByRole('navigation')
          .getByRole('button', { name: 'Информация', exact: true }),
      ).toBeVisible();
      await expectMobileProgressionClass(page, 'Волшебник', {
        editing: false,
      });
      // UI-51/DQ-X2: в мобильном просмотре поле и кнопка опыта на месте.
      const mobileProgression = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        mobileProgression.getByText('Опыт к начислению', { exact: true }),
      ).toBeVisible();
      await expect(
        mobileProgression.getByRole('button', {
          name: 'Добавить опыт',
          exact: true,
        }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-info-ru.png');

      await openMobileSection(page, 'Характеристики', 'stats-section');
      await screenshotPage(page, 'sheet-dnd-mobile-stats-ru.png');

      await openMobileSection(page, 'Боевые параметры', 'combat-section');
      await screenshotPage(page, 'sheet-dnd-mobile-combat-ru.png');

      await openMobileSection(
        page,
        'Инвентарь и настройка',
        'inventory-section',
      );
      await screenshotPage(page, 'sheet-dnd-mobile-inventory-ru.png');

      await openMobileSection(page, 'Заклинания', 'spells-section');
      await screenshotPage(page, 'sheet-dnd-mobile-spells-ru.png');
    },
  );

  test(
    'mobile: редактирование ключевых секций',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { language: 'ru' });
      await openApp(page, sheetPath(gameCharacterId('dnd')));

      await expectViewMode(page);
      await startEditing(page);
      await expect(editModeToggle(page)).toHaveAttribute(
        'aria-label',
        'Готово',
      );
      const statsBar = page.getByTestId('compact-stats-bar');
      await expect(statsBar.locator('input[type="number"]')).toHaveCount(6);
      await expectMobileProgressionClass(page, 'Волшебник', {
        editing: true,
      });
      const mobileProgression = page
        .locator('#progression-section:visible')
        .first();
      await expect(
        mobileProgression.getByRole('spinbutton', {
          name: 'Опыт к начислению',
        }),
      ).toBeVisible();
      await expect(
        mobileProgression.getByRole('button', {
          name: 'Добавить опыт',
          exact: true,
        }),
      ).toBeVisible();
      await screenshotPage(page, 'sheet-dnd-mobile-edit-stats-ru.png');

      await openMobileSection(page, 'Характеристики', 'stats-section');
      // Черновик чистый: смена секции не поднимает диалог.
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      const skills = page.locator('#skills-card:visible').first();
      await expect(skills.locator('input[type="number"]').nth(2)).toHaveValue(
        '2',
      );
      await screenshotPage(page, 'sheet-dnd-mobile-edit-skills-ru.png');

      await openMobileSection(
        page,
        'Инвентарь и настройка',
        'inventory-section',
      );
      const inventory = page.locator('#inventory-box:visible').first();
      await expectInputValue(inventory, 'Spellbook');
      await screenshotPage(page, 'sheet-dnd-mobile-edit-inventory-ru.png');
    },
  );

  test(
    'mobile: самый длинный RU-класс «Изобретатель» не обрезан (view и edit)',
    { tag: '@mobile' },
    async ({ page, context }) => {
      await prepare(context, { authenticated: false });
      const account = await registerAccount(page, 'dnd-artificer', 'DND QA');
      const payload = await seededCharacterPayload('dnd');
      const id = await createCharacterViaApi(page, {
        ...payload,
        name: 'QA Artificer',
        characterClass: 'Artificer',
      });
      await signInViaUI(page, account);
      // Вход переносит язык профиля в cookie, поэтому RU ставим уже после
      // него — иначе форма входа искала бы английские подписи.
      const preferences = await page.request.put('/api/auth/preferences', {
        data: { language: 'ru' },
      });
      expect(preferences.status(), 'язык профиля переключён на ru').toBe(200);
      await openApp(page, sheetPath(id));

      await expectViewMode(page);
      await expectMobileProgressionClass(page, 'Изобретатель', {
        editing: false,
      });

      await startEditing(page);
      await expectMobileProgressionClass(page, 'Изобретатель', {
        editing: true,
      });
    },
  );
});
