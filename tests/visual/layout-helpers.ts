import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Геометрия DOM и общие проверки раскладки для визуальных спеков: боксы и
 * пересечения (display / scene-transform / sheet-tables) и футер экрана
 * игроков (display / scene-transform). Вынесено, чтобы спеки не держали
 * одинаковые копии `Box`/`requireBox` и цикла по подписям футера.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Прямоугольники пересекаются больше чем на 1 px (допуск на субпиксели). */
export function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}

/** Геометрия элемента; отсутствие бокса (элемент не отрисован) валит тест. */
export async function requireBox(
  locator: Locator,
  label: string,
): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label}: элемент имеет геометрию`).not.toBeNull();
  return box!;
}

/** Дождаться, что экран получил `ready` по SSE и перешёл в live-режим. */
export async function expectDisplayLive(page: Page): Promise<void> {
  await expect(
    page.getByTestId('display-refresh-mode'),
    'экран получил live-режим SSE',
  ).toHaveAttribute('data-mode', 'live');
}

/**
 * Счётчик GET публичного payload (не SSE `/events`) для проверки live и
 * fallback-режимов. Возвращает функцию чтения счётчика.
 */
export function watchDisplayPolls(page: Page, token: string): () => number {
  let polls = 0;
  const path = `/api/display/${encodeURIComponent(token)}`;
  page.on('request', (request) => {
    if (
      request.method() === 'GET' &&
      new URL(request.url()).pathname === path
    ) {
      polls += 1;
    }
  });
  return () => polls;
}

/**
 * UI-13: футер экрана игроков не вылезает вбок. Скроллер `display-screen` и
 * сам футер не шире окна, режим обновления и подсказка остаются в отступах
 * `px-6` и переносятся, а не режутся. `body`/`main` переполнение внутри
 * скроллера экрана не видят, поэтому проверяем его напрямую.
 */
export async function expectDisplayFooterFits(page: Page): Promise<void> {
  const screen = page.getByTestId('display-screen');
  const footer = screen.locator('footer');
  await expect(footer).toBeVisible();
  const footerBox = await requireBox(footer, 'футер');
  const screenOverflow = await screen.evaluate(
    (element) => element.scrollWidth - element.clientWidth,
  );
  expect(
    screenOverflow,
    'UI-13: скроллер экрана не шире окна',
  ).toBeLessThanOrEqual(1);
  const footerOverflow = await footer.evaluate(
    (element) => element.scrollWidth - element.clientWidth,
  );
  expect(footerOverflow, 'UI-13: футер не вылезает вбок').toBeLessThanOrEqual(
    1,
  );

  for (const [label, element] of [
    ['режим обновления', footer.getByTestId('display-refresh-mode')],
    [
      'подсказка',
      footer
        .locator('span')
        .filter({ hasText: /Only visible tokens are shown/ }),
    ],
  ] as const) {
    await expect(element, `${label} футера видна`).toBeVisible();
    const box = await requireBox(element, `${label} футера`);
    expect(
      box.x,
      `UI-13: ${label} не уходит влево за отступ`,
    ).toBeGreaterThanOrEqual(footerBox.x + 24 - 1);
    expect(
      box.x + box.width,
      `UI-13: ${label} не обрезана справа`,
    ).toBeLessThanOrEqual(footerBox.x + footerBox.width - 24 + 1);
    const overflow = await element.evaluate(
      (node) => node.scrollWidth - node.clientWidth,
    );
    expect(
      overflow,
      `UI-13: ${label} переносится, а не режется`,
    ).toBeLessThanOrEqual(1);
  }
}
