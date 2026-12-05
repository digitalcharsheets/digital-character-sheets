import { expect, test } from '@playwright/test';

import { openApp, prepare, screenshotPage } from './helpers';

/**
 * ─── LANDMARK: CONTENT WIDTH ───────────────────────────────────────────────
 * Ширина контента ядра — `--shell-max` (1152), карточки занимают столько
 * колонок, сколько помещается при минимальной ширине 18rem (16rem в компакте).
 * Тест фиксирует ширину shell и лестницу колонок: 1152 → 3/4, 960 → 3,
 * 720 → 2. До 1760 контент больше не растёт — это отдельный `full`-режим листов.
 */

/** Сколько колонок в первом ряду сетки карточек. */
async function columnCount(page: import('@playwright/test').Page) {
  return page
    .getByTestId('archive-character')
    .first()
    .evaluate((element) => {
      let node = element.parentElement;
      while (node && getComputedStyle(node).display !== 'grid') {
        node = node.parentElement;
      }
      if (!node) return 0;
      return getComputedStyle(node)
        .gridTemplateColumns.split(' ')
        .filter(Boolean).length;
    });
}

async function contentWidth(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const shell = main?.firstElementChild;
    return shell instanceof HTMLElement
      ? Math.round(shell.getBoundingClientRect().width)
      : 0;
  });
}

test.describe('ширина контента и сетка карточек', { tag: '@desktop' }, () => {
  test('колонки по месту, ширина ограничена @fast', async ({
    page,
    context,
  }) => {
    await prepare(context);
    await openApp(page, '/');

    const cases: { width: number; columns: number; shell: number }[] = [
      { width: 1920, columns: 3, shell: 1152 },
      { width: 1760, columns: 3, shell: 1152 },
      { width: 1440, columns: 3, shell: 1152 },
      { width: 1024, columns: 3, shell: 960 },
      { width: 768, columns: 2, shell: 720 },
    ];

    for (const entry of cases) {
      await page.setViewportSize({ width: entry.width, height: 900 });
      await expect
        .poll(() => columnCount(page), { timeout: 5_000 })
        .toBe(entry.columns);
      const shell = await contentWidth(page);
      expect(shell, `${entry.width}: shell 1152/960/720`).toBe(entry.shell);
    }
  });

  /*
    На дашборде компакт — это плотная сетка, а не одна колонка: минимальная
    ширина карточки падает с 18rem до 16rem, поэтому в shell 1152 появляется
    четвёртая колонка (в обычном виде — три). Лист живёт по другому правилу
    (одна колонка), его проверяют сценарии листа.
  */
  test('компактный вид: карточки мельче, колонок больше', async ({
    page,
    context,
  }) => {
    await prepare(context, { viewMode: 'compact' });
    await openApp(page, '/');

    for (const entry of [
      { width: 1440, columns: 4 },
      { width: 1760, columns: 4 },
    ]) {
      await page.setViewportSize({ width: entry.width, height: 900 });
      await expect
        .poll(() => columnCount(page), { timeout: 5_000 })
        .toBe(entry.columns);
      const shell = await contentWidth(page);
      expect(shell, `${entry.width}: shell 1152`).toBe(1152);
    }

    // Плотная карточка — единственный вид, где текстовая кнопка и иконки
    // должны быть одной высоты (32 px). Снимок фиксирует именно этот ряд.
    await page.setViewportSize({ width: 1440, height: 900 });
    await screenshotPage(page, 'dashboard-compact-en.png');
  });

  test('на телефоне карточки в одну колонку', async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/');
    await page.setViewportSize({ width: 393, height: 800 });
    await expect.poll(() => columnCount(page), { timeout: 5_000 }).toBe(1);
  });
});

test.describe('карточки в ряду', { tag: ['@fast', '@desktop'] }, () => {
  test('одной высоты, даже если бейдж длиннее', async ({ page, context }) => {
    await prepare(context);
    await openApp(page, '/');
    await page.setViewportSize({ width: 1440, height: 900 });

    const rows = await page
      .getByTestId('character-card')
      .evaluateAll((cards) => {
        const byTop = new Map<number, number[]>();
        for (const card of cards) {
          const rect = card.getBoundingClientRect();
          const top = Math.round(rect.top);
          byTop.set(top, [...(byTop.get(top) ?? []), Math.round(rect.height)]);
        }
        return [...byTop.values()];
      });

    expect(rows.length, 'в фикстуре несколько карточек').toBeGreaterThan(0);
    for (const [index, heights] of rows.entries()) {
      expect(
        new Set(heights).size,
        `ряд ${index + 1}: высоты ${heights.join(', ')}`,
      ).toBe(1);
    }
  });
});
