import { expect, test } from '@playwright/test';

import { workspaceHall } from './gm-workspace-helpers';
import { expectNoHorizontalOverflow, openApp } from './helpers';

test.describe('мастерская (планшет)', () => {
  test('tablet: сцены полосой, канвас на всю ширину, панель по кнопке', async ({
    page,
    context,
  }) => {
    const { partyId, hall } = await workspaceHall(page, context);
    for (const width of [768, 816, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await openApp(page, `/tables/${partyId}/gm?mode=edit&scene=${hall.id}`);
      await expect(page.getByTestId('gm-workspace-edit')).toBeVisible();
      await expect(
        page.locator('[data-testid="gm-run-scenes"][data-variant="strip"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="gm-run-scenes"][data-variant="sidebar"]'),
      ).toHaveCount(0);
      await expect(page.getByTestId('scene-canvas')).toBeVisible();
      await expect(
        page.getByTestId('gm-run-scene-create-chapter'),
      ).toBeVisible();
      await expect(
        page.getByTestId('gm-run-scene-node-menu').first(),
      ).toBeVisible();
      const panelToggle = page.getByTestId('scene-editor-properties-toggle');
      await expect(panelToggle).toBeVisible();
      await panelToggle.click();
      await expect(page.getByTestId('scene-properties-panel')).toBeVisible();
      await expectNoHorizontalOverflow(page);

      await page.getByTestId('gm-run-scene-node-menu').first().click();
      await expect(page.getByTestId('gm-workspace-tree-menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('gm-workspace-tree-menu')).toHaveCount(0);
    }
  });
});
