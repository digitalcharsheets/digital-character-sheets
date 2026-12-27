import { expect, test } from '@playwright/test';

import {
  WALL_MODES_BACKGROUND,
  WALL_MODES_GRID,
  WALL_MODES_PATCH,
  WALL_MODES_SCENE_NAME,
} from '../support/scene-wall-modes';
import { screenshotPage } from './helpers';
import { openScratchViewer, seedScratchScene } from './scene-scratch-helpers';

/**
 * Фикстура «Wall modes» в просмотрщике: закрытые rect/ellipse/polygon/path
 * в line/area, открытые polyline/path/arc и токены за/на/перед area-стеной.
 * Flat, skew и диорама — один и тот же набор данных, разные рендеры.
 */
test(
  'desktop: wall-modes — flat, skew и диорама',
  { tag: ['@desktop'] },
  async ({ page, context }) => {
    const scratch = await seedScratchScene(page, context, {
      scratchName: 'Wall modes scratch',
      sceneName: WALL_MODES_SCENE_NAME,
      grid: WALL_MODES_GRID,
      background: WALL_MODES_BACKGROUND,
      patch: WALL_MODES_PATCH,
    });
    await openScratchViewer(
      page,
      context,
      scratch.partyId,
      WALL_MODES_SCENE_NAME,
    );

    await page.getByTestId('scene-view-flat').click();
    await expect(
      page.getByTestId('scene-viewer').getByTestId('display-scene'),
    ).toHaveAttribute('data-view', 'flat');
    await expect(page.getByTestId('scene-canvas')).toBeVisible();
    await screenshotPage(page, 'wall-modes-flat-desktop-en.png', {
      maskAvatar: false,
    });

    await page.getByTestId('scene-view-skew').click();
    await expect(
      page.getByTestId('scene-viewer').getByTestId('display-scene'),
    ).toHaveAttribute('data-view', 'skew');
    await screenshotPage(page, 'wall-modes-skew-desktop-en.png', {
      maskAvatar: false,
    });

    await page.getByTestId('scene-view-diorama').click();
    await expect(page.getByTestId('diorama-svg')).toBeVisible();
    await screenshotPage(page, 'wall-modes-diorama-desktop-en.png', {
      maskAvatar: false,
    });
  },
);
