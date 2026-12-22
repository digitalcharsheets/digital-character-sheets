import { expect, test, type Locator } from '@playwright/test';

import {
  expectNoHorizontalOverflow,
  expectViewMode,
  getState,
  openApp,
  prepare,
  screenshotPage,
  sheetPath,
} from './helpers';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Прямоугольники пересекаются больше чем на 1 px (допуск на субпиксели). */
function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}

async function requireBox(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label}: элемент имеет геометрию`).not.toBeNull();
  return box!;
}

/**
 * ─── LANDMARK: SHEET TABLES ───────────────────────────────────────────────
 * «Столы (N)» в шапке листа: владелец видит все свои столы, где привязан
 * лист, и предупреждение multi-table. Привязка здесь не выполняется — это
 * навигация; attach живёт в столе.
 */
test.describe('лист ↔ столы', { tag: '@desktop' }, () => {
  test(
    'попап «Столы (N)» и multi-table warning',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, sheetPath(getState().dndId));
      // Лист владельца под попапом — в просмотре: эталон фиксирует новый вид.
      await expectViewMode(page);

      const button = page.getByTestId('tables-button');
      await expect(button).toBeVisible();
      // Фикстура привязывает лист к двум активным столам и двум архивным:
      // попап показывает все столы листа, а архивные строки помечены бейджем.
      await expect(button).toContainText('Tables (4)');

      await button.click();
      const warning = page.getByTestId('multi-table-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('HP, inventory and notes are shared');
      await expect(page.getByTestId('character-table-link')).toHaveCount(4);
      await expect(
        page.getByTestId('character-table-link').filter({
          hasText: 'The Glass Canyon',
        }),
      ).toHaveAttribute('href', `/tables/${parties!.gmId}`);

      // Вход по коду доступен прямо из попапа листа.
      await expect(page.getByTestId('sheet-join-by-code')).toBeVisible();
      await page.getByTestId('sheet-join-by-code').click();
      await expect(page.getByTestId('join-by-code-dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByTestId('join-by-code-dialog')).toHaveCount(0);

      await screenshotPage(page, 'table-sheet-links-en.png');
    },
  );
});

/**
 * ─── LANDMARK: SHEET TABLES MOBILE ────────────────────────────────────────
 * На телефоне «Столы» — иконка без подписи в мобильной шапке: доступное имя
 * со счётчиком, тач-цель `icon-header` (32 px), рядом с остальными
 * действиями. На 412 шапка остаётся в одну строку; на 320–360 действия
 * переносятся, но не перекрывают друг друга. Попап открывается и на 412, и
 * на 320 не шире окна. Для DH1, у которой имя в шапке остаётся, «Столы» не
 * должны сжимать его в полоску: 412 — одна строка, 320–360 — перенос
 * действий.
 */
test.describe('лист ↔ столы на телефоне', { tag: '@mobile' }, () => {
  test(
    'кнопка «Столы»: иконка со счётчиком, попап и ширина 320–412',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, sheetPath(getState().dndId));
      await expectViewMode(page);

      const header = page.locator('header.app-header');
      const button = page.getByTestId('tables-button');
      const themeButton = header.getByRole('button', {
        name: /toggle theme|переключить тему/i,
      });
      const userButton = header.getByRole('button', {
        name: /Open user menu/i,
      });

      for (const width of [320, 360, 412]) {
        await page.setViewportSize({ width, height: 839 });
        await expect(header).toBeVisible();
        await expect(button).toBeVisible();

        // Иконка без подписи: доступное имя «Tables (4)», подписи в тексте
        // кнопки нет, счётчик вынесен в бейдж.
        await expect(button).toHaveAttribute('aria-label', 'Tables (4)');
        await expect(button).not.toContainText('Tables');
        await expect(page.getByTestId('tables-count')).toHaveText('4');

        const tablesBox = await requireBox(button, `${width}: «Столы»`);
        expect(
          tablesBox.width,
          `${width}: компактная кнопка «Столы»`,
        ).toBeGreaterThanOrEqual(32);
        expect(
          tablesBox.width,
          `${width}: компактная кнопка «Столы»`,
        ).toBeLessThanOrEqual(36);
        expect(tablesBox.height).toBeGreaterThanOrEqual(32);

        // Остальные действия шапки не уменьшены (40 px, как было) и не
        // наезжают на «Столы», логотип и друг на друга.
        const actions: [string, Locator][] = [
          ['логотип', header.locator('img').first()],
          ['Inspiration', header.getByRole('group', { name: 'Inspiration' })],
          ['Share', header.getByTestId('share-button')],
          ['History', header.getByTestId('history-button')],
          ['Theme', themeButton],
          ['User', userButton],
        ];
        const boxes = await Promise.all(
          actions.map(async ([name, target]) => {
            await expect(target, `${width}: ${name} виден`).toBeVisible();
            return [
              name,
              await requireBox(target, `${width}: ${name}`),
            ] as const;
          }),
        );
        for (const [name, box] of boxes) {
          expect(
            boxesOverlap(tablesBox, box),
            `${width}: «Столы» перекрывает «${name}»`,
          ).toBe(false);
          if (name !== 'логотип' && name !== 'Inspiration') {
            expect(
              box.width,
              `${width}: ${name} не уже 40 px`,
            ).toBeGreaterThanOrEqual(40);
            expect(
              box.height,
              `${width}: ${name} не ниже 40 px`,
            ).toBeGreaterThanOrEqual(40);
          }
        }
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            expect(
              boxesOverlap(boxes[i][1], boxes[j][1]),
              `${width}: «${boxes[i][0]}» перекрывает «${boxes[j][0]}»`,
            ).toBe(false);
          }
        }

        // На 412 шапка — одна строка; на 320–360 действия переносятся.
        if (width === 412) {
          await expect
            .poll(async () => Math.round((await header.boundingBox())!.height))
            .toBeLessThan(100);
          const identity = await requireBox(
            header.locator('.header-identity'),
            '412: identity',
          );
          const actionsBox = await requireBox(
            header.locator('.header-actions'),
            '412: actions',
          );
          const centre = (box: Box) => box.y + box.height / 2;
          expect(
            Math.abs(centre(identity) - centre(actionsBox)),
            '412: identity и действия в одной строке',
          ).toBeLessThanOrEqual(8);
        }

        // Кнопка «Столы» не конфликтует с тумблером правки в рейле.
        const editToggle = page.locator('nav').getByTestId('edit-mode-toggle');
        await expect(editToggle).toBeVisible();
        const editBox = await requireBox(editToggle, `${width}: правка`);
        expect(
          boxesOverlap(tablesBox, editBox),
          `${width}: «Столы» не пересекается с тумблером правки`,
        ).toBe(false);

        // На 320–360 проверяем саму шапку: контент листа в эту полосу не
        // входит, а шапка обязана уложиться без горизонтального излишка.
        const headerOverflow = await page.evaluate(() => {
          const element = document.querySelector('header.app-header');
          const inner = element?.querySelector('.header-inner');
          return {
            header: element ? element.scrollWidth - element.clientWidth : 0,
            inner: inner ? inner.scrollWidth - inner.clientWidth : 0,
          };
        });
        expect(
          headerOverflow.header,
          `${width}: шапка не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
        expect(
          headerOverflow.inner,
          `${width}: строка шапки не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
      }

      // Попап на 412: данные и предупреждение на месте, ширина в пределах
      // окна, горизонтального скролла внутри нет.
      await page.setViewportSize({ width: 412, height: 839 });
      await button.click();
      const warning = page.getByTestId('multi-table-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('HP, inventory and notes are shared');
      await expect(page.getByTestId('character-table-link')).toHaveCount(4);
      await expect(
        page.getByTestId('character-table-link').filter({
          hasText: 'The Glass Canyon',
        }),
      ).toHaveAttribute('href', `/tables/${parties!.gmId}`);
      await expect(page.getByTestId('sheet-join-by-code')).toBeVisible();

      const popover = page.locator('[data-radix-popper-content-wrapper]');
      await expect(popover).toBeVisible();
      const popoverBox = await requireBox(popover, '412: попап');
      expect(
        popoverBox.x,
        '412: попап не вылезает влево',
      ).toBeGreaterThanOrEqual(0);
      expect(
        popoverBox.x + popoverBox.width,
        '412: попап не вылезает вправо',
      ).toBeLessThanOrEqual(412);
      const popoverOverflow = await page.evaluate(() => {
        const content = document.querySelector(
          '[data-radix-popper-content-wrapper] > *',
        );
        if (!(content instanceof HTMLElement)) return null;
        return content.scrollWidth - content.clientWidth;
      });
      expect(popoverOverflow, 'попап найден').not.toBeNull();
      expect(popoverOverflow!, 'попап не скроллится вбок').toBeLessThanOrEqual(
        1,
      );
      await expectNoHorizontalOverflow(page);

      await page.keyboard.press('Escape');
      await expect(warning).toBeHidden();

      // На 320 попап не шире окна с зазором: ширина ограничена CSS, а не
      // только сдвигом Radix.
      await page.setViewportSize({ width: 320, height: 839 });
      await expect(button).toBeVisible();
      await button.click();
      await expect(warning).toBeVisible();
      const narrowBox = await requireBox(popover, '320: попап');
      expect(
        narrowBox.x,
        '320: попап не вылезает влево',
      ).toBeGreaterThanOrEqual(7);
      expect(
        narrowBox.x + narrowBox.width,
        '320: попап не вылезает вправо',
      ).toBeLessThanOrEqual(313);
      await page.keyboard.press('Escape');
      await expect(warning).toBeHidden();
    },
  );

  test(
    'DH1: «Столы» не сжимают имя; 412 — одна строка, 320–360 — перенос',
    { tag: '@fast' },
    async ({ page, context }) => {
      const parties = getState().parties;
      test.skip(!parties, 'столы не посеяны: нет data-dir');

      await prepare(context);
      await openApp(page, sheetPath(getState().dhId));
      await expectViewMode(page);

      const header = page.locator('header.app-header');
      const button = page.getByTestId('tables-button');
      const name = header.locator('.header-character-info h2');
      const actions: [string, Locator][] = [
        ['Столы', button],
        ['Share', header.getByTestId('share-button')],
        ['History', header.getByTestId('history-button')],
        [
          'Theme',
          header.getByRole('button', {
            name: /toggle theme|переключить тему/i,
          }),
        ],
        ['User', header.getByRole('button', { name: /Open user menu/i })],
      ];

      for (const width of [412, 360, 320]) {
        await page.setViewportSize({ width, height: 839 });
        await expect(header).toBeVisible();
        await expect(name).toBeVisible();
        await expect(name).toHaveText('Lucius Varn');
        await expect(button).toBeVisible();

        // Логотип не сжат и не наезжает на имя; само имя не сжато в полоску.
        const logo = await requireBox(
          header.locator('img').first(),
          `${width}: логотип DH`,
        );
        expect(Math.round(logo.width), `${width}: знак 40 px`).toBe(40);
        expect(Math.round(logo.height), `${width}: знак 40 px`).toBe(40);
        const nameBox = await requireBox(name, `${width}: имя DH`);
        expect(
          nameBox.width,
          `${width}: имя DH не сжато`,
        ).toBeGreaterThanOrEqual(70);
        expect(
          boxesOverlap(logo, nameBox),
          `${width}: логотип не наезжает на имя`,
        ).toBe(false);

        const boxes = await Promise.all(
          actions.map(async ([label, target]) => {
            await expect(target, `${width}: ${label} виден`).toBeVisible();
            return [
              label,
              await requireBox(target, `${width}: ${label}`),
            ] as const;
          }),
        );
        for (const [label, box] of boxes) {
          expect(
            boxesOverlap(box, nameBox),
            `${width}: «${label}» перекрывает имя`,
          ).toBe(false);
        }
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            expect(
              boxesOverlap(boxes[i][1], boxes[j][1]),
              `${width}: «${boxes[i][0]}» перекрывает «${boxes[j][0]}»`,
            ).toBe(false);
          }
        }

        const headerHeight = Math.round((await header.boundingBox())!.height);
        if (width === 412) {
          expect(headerHeight, '412: DH-шапка в одну строку').toBeLessThan(100);
        } else {
          // На 320–360 «Столы» и остальные действия уходят на вторую строку,
          // а имя остаётся на первой и не сжимается.
          expect(
            headerHeight,
            `${width}: DH-шапка переносит действия`,
          ).toBeGreaterThan(100);
        }

        const headerOverflow = await page.evaluate(() => {
          const element = document.querySelector('header.app-header');
          const inner = element?.querySelector('.header-inner');
          return {
            header: element ? element.scrollWidth - element.clientWidth : 0,
            inner: inner ? inner.scrollWidth - inner.clientWidth : 0,
          };
        });
        expect(
          headerOverflow.header,
          `${width}: шапка не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
        expect(
          headerOverflow.inner,
          `${width}: строка шапки не вылезает вбок`,
        ).toBeLessThanOrEqual(1);
      }
    },
  );
});
