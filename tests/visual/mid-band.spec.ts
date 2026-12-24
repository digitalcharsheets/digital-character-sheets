import { expect, test, type Page } from '@playwright/test';

import {
  expectNoHorizontalOverflow,
  openApp,
  prepare,
  screenshotPage,
} from './helpers';

/**
 * Геометрия сетки «Мои столы»: число ячеек в первом ряду, высота плитки
 * создания и высота карточки стола (если она есть). Считаем по
 * прямоугольникам, а не по `grid-template-columns`: на телефоне колонка одна
 * и явного шаблона в CSS нет.
 */
async function tableGridLayout(page: Page) {
  return page.getByTestId('create-table-tile').evaluate((tile) => {
    const grid = tile.parentElement;
    if (!grid) throw new Error('у плитки создания нет сетки');
    const rects = [...grid.children].map((child) =>
      child.getBoundingClientRect(),
    );
    const firstTop = Math.min(...rects.map((rect) => rect.top));
    const party = grid.querySelector('[data-testid="party-card"]');
    return {
      cells: rects.length,
      columns: rects.filter((rect) => Math.abs(rect.top - firstTop) < 2).length,
      tileHeight: Math.round(tile.getBoundingClientRect().height),
      partyHeight: party
        ? Math.round(party.getBoundingClientRect().height)
        : null,
    };
  });
}

/**
 * ─── LANDMARK: PHONE_BAND_641_767 ──────────────────────────────────────────
 * Телефонный режим начинается с `< 768 px` (`isPhoneView` в
 * `src/lib/viewport.ts`), но мобильные правила `.compact-mobile-card`
 * включались только до 640: карточки в полосе 641–767 получали телефонную
 * разметку без её раскладки. Теперь обе границы совпадают с порогом 768.
 *
 * Снимки фиксируют саму полосу 641/767 (раньше эталонов для неё не было),
 * а проверки на 390 и 768+ стерегут края: на 390 телефонная укладка должна
 * остаться прежней, на 768 и шире — вернуться обычная карточка.
 *
 * Сетка «Мои столы» живёт по тому же порогу: до 768 одна колонка и
 * компактные плитки действий, с 768 — две/три колонки и ячейки 234 px.
 */
test.describe(
  'полоса 641–767: телефонная укладка карточек',
  { tag: '@mobile' },
  () => {
    test(
      '641 и 767: карточки складываются как на телефоне @fast',
      { tag: '@fast' },
      async ({ page, context }) => {
        await prepare(context);

        // 390 — контрольная точка «как было»: правила уже применялись до 640.
        // Имена эталонов — литералами: visual-naming сканирует спеки статически.
        const cases = [
          { width: 390 },
          { width: 641, shot: 'dashboard-641-en.png' },
          { width: 767, shot: 'dashboard-767-en.png' },
        ];
        for (const { width, shot } of cases) {
          await page.setViewportSize({ width, height: 900 });
          await openApp(page, '/');
          await expectNoHorizontalOverflow(page);

          const layout = await page
            .locator('.compact-mobile-card')
            .first()
            .evaluate((card) => {
              const actions = card.querySelector('.actions-wrapper');
              const style = actions ? getComputedStyle(actions) : null;
              return {
                justify: style?.justifyContent,
                gap: style?.gap,
                direction: style?.flexDirection,
                media640: window.matchMedia('(max-width: 640px)').matches,
                media767: window.matchMedia('(max-width: 767px)').matches,
              };
            });

          expect(
            layout.justify,
            `${width}: действия карточки разнесены по краям`,
          ).toBe('space-between');
          expect(layout.gap, `${width}: зазор действий 0.5rem`).toBe('8px');
          expect(layout.direction, `${width}: действия в строку`).toBe('row');
          expect(layout.media767, `${width}: телефонная полоса`).toBe(true);
          expect(layout.media640, `${width}: выше старой границы 640`).toBe(
            width <= 640,
          );

          const tables = await tableGridLayout(page);
          expect(tables.columns, `${width}: «Мои столы» в одну колонку`).toBe(
            1,
          );
          expect(
            tables.tileHeight,
            `${width}: плитка действия компактная`,
          ).toBeLessThanOrEqual(120);
          expect(
            tables.tileHeight,
            `${width}: плитка не схлопнулась`,
          ).toBeGreaterThanOrEqual(64);
          if (tables.partyHeight !== null) {
            expect(
              tables.partyHeight,
              `${width}: карточка стола остаётся высокой`,
            ).toBeGreaterThanOrEqual(220);
            expect(tables.partyHeight).toBeLessThanOrEqual(250);
          }
          await expect(
            page.getByText('Invite players and open the table on a TV'),
            `${width}: описание плитки скрыто на телефоне`,
          ).toBeHidden();
          await expect(
            page.getByText('Enter the invite code from your GM'),
            `${width}: описание входа скрыто на телефоне`,
          ).toBeHidden();

          if (shot) {
            // Снимаем саму полосу: карточки персонажей, а не шапку дашборда.
            // Прокрутка к первой карточке ставит её в кадр одинаково в обоих
            // прогонах; эталон показывает телефонную укладку (ряд действий
            // `space-between`) в 641 и 767.
            const card = page.locator('.compact-mobile-card').first();
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeInViewport();
            await screenshotPage(page, shot);
          }
        }
      },
    );

    test(
      '768 и шире: обычная карточка без compact-mobile-card @fast',
      { tag: '@fast' },
      async ({ page, context }) => {
        await prepare(context);

        for (const width of [768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await openApp(page, '/');
          await expect(
            page.locator('.compact-mobile-card'),
            `${width}: телефонная карточка не нужна`,
          ).toHaveCount(0);
          await expect(
            page.getByTestId('character-card').first(),
          ).toBeVisible();
          await expectNoHorizontalOverflow(page);

          const tables = await tableGridLayout(page);
          // Колонок не больше, чем ячеек: без посеянных столов в сетке только
          // две плитки действий, и третью колонку нечем наблюдать.
          const expectedColumns = Math.min(width >= 1024 ? 3 : 2, tables.cells);
          expect(tables.columns, `${width}: колонок в сетке столов`).toBe(
            expectedColumns,
          );
          expect(
            tables.tileHeight,
            `${width}: ячейка плитки на md+ остаётся 234 px`,
          ).toBeGreaterThanOrEqual(230);
          expect(tables.tileHeight).toBeLessThanOrEqual(240);
          if (tables.partyHeight !== null) {
            expect(
              tables.partyHeight,
              `${width}: карточка и плитка одной высоты`,
            ).toBe(tables.tileHeight);
          }
          await expect(
            page.getByText('Invite players and open the table on a TV'),
            `${width}: описание плитки видно с md`,
          ).toBeVisible();
        }
      },
    );
  },
);
