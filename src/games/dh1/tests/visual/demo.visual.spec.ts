import { expect, test } from '@playwright/test';

import {
  openApp,
  prepare,
  screenshotPage,
} from '../../../../../tests/visual/helpers';

/** Демо-превью DH1 на host-странице `/demo`; страница принадлежит хосту. */
test.describe('демо Dark Heresy', { tag: '@plugin:dh1' }, () => {
  test('demo — превью персонажа DH1 (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/demo');

    await page
      .getByRole('button', { name: 'Dark Heresy · 1st Edition' })
      .click();
    await expect(page.getByText('Demo Mode Active')).toBeVisible();
    await expect(page.getByText('Inquisitor Vane').first()).toBeVisible();

    // В узком контейнере /demo заголовки локаций переносятся на вторую
    // строку, а не обрезаются: проверяем и отсутствие многоточия, и title.
    const armorHeadings = page.locator('[data-testid="armor-display"] h4');
    await expect(armorHeadings).toHaveCount(6);
    const armorHeaders = await armorHeadings.evaluateAll((nodes) =>
      nodes.map((node) => ({
        text: (node.textContent ?? '').trim(),
        title: node.getAttribute('title'),
        clipped: node.scrollWidth > node.clientWidth + 1,
        ellipsis: getComputedStyle(node).textOverflow === 'ellipsis',
      })),
    );
    expect(armorHeaders, 'локации попаданий на /demo').toHaveLength(6);
    expect(
      armorHeaders.filter((item) => item.clipped || item.ellipsis),
      'заголовки локаций на /demo не обрезаны',
    ).toEqual([]);
    for (const item of armorHeaders) {
      expect(item.title, `${item.text}: подсказка`).toBe(item.text);
    }
    expect(
      armorHeaders.map((item) => item.text),
      'полные названия частей тела на /demo',
    ).toEqual([
      'Head',
      'Left Arm',
      'Body',
      'Right Arm',
      'Left Leg',
      'Right Leg',
    ]);

    await screenshotPage(page, 'demo-dh-en.png');
  });
});
