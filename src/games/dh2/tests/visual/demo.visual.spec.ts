import { expect, test } from '@playwright/test';

import {
  openApp,
  prepare,
  screenshotPage,
} from '../../../../../tests/visual/helpers';

/** Демо-превью DH2 на host-странице `/demo`; страница принадлежит хосту. */
test.describe('демо Dark Heresy 2e', { tag: '@plugin:dh2' }, () => {
  test('demo — превью персонажа DH2 (en)', async ({ page, context }) => {
    await prepare(context, { authenticated: false });
    await openApp(page, '/demo');

    await page
      .getByRole('button', { name: 'Dark Heresy · 2nd Edition' })
      .click();
    await expect(page.getByText('Interrogator Vane').first()).toBeVisible();
    await screenshotPage(page, 'demo-dh2-en.png');

    // В узком контейнере /demo «Right Arm»/«Right Leg» раньше резались до
    // «Right …»: заголовок переносится на вторую строку и получает title.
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

    // 2e-лист с пси и элитными: блок аптитюд/пси в info-секции. Превью
    // перерисовывается после выбора редакции, поэтому скролл повторяем.
    const infoSection = page.locator('#info-section');
    await expect(infoSection).toBeVisible({ timeout: 15_000 });
    await expect(async () => {
      await infoSection.scrollIntoViewIfNeeded();
    }).toPass({ timeout: 15_000 });
    await screenshotPage(page, 'demo-dh2-info-en.png');
  });
});
