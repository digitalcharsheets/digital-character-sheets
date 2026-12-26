import { expect, test } from '@playwright/test';

import { getSceneTemplate } from '@/lib/scene';

import { screenshotPage } from './helpers';
import {
  openScratchDisplay,
  openScratchViewer,
  seedScratchScene,
} from './scene-scratch-helpers';

/**
 * Area-стены в диораме на реальных пресетах `room`/`arena`: просмотр и ТВ.
 * GM-RUN в этот этап остаётся flat (area-заливка flat — этап 3). Старые
 * line-эталоны (arena, viewer) не меняются.
 */
test.describe('area-стены: room и arena', () => {
  test(
    'desktop: диорама и ТВ для room и arena',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      for (const { templateId, sceneName, viewer, tv } of [
        {
          templateId: 'room',
          sceneName: 'Area room',
          viewer: 'area-room-diorama-desktop-en.png',
          tv: 'area-room-tv-en.png',
        },
        {
          templateId: 'arena',
          sceneName: 'Area arena',
          viewer: 'area-arena-diorama-desktop-en.png',
          tv: 'area-arena-tv-en.png',
        },
      ] as const) {
        const template = getSceneTemplate(templateId);
        if (!template) throw new Error(`${templateId} template missing`);
        const scratch = await seedScratchScene(page, context, {
          scratchName: `${sceneName} scratch`,
          sceneName,
          grid: template.grid,
          background: template.background,
          patch: {
            texture: template.texture,
            primitives: template.primitives,
            tokens: template.tokens,
          },
        });

        await openScratchViewer(page, context, scratch.partyId, sceneName);
        await page.getByTestId('scene-view-diorama').click();
        await expect(page.getByTestId('diorama-svg')).toBeVisible();
        await screenshotPage(page, viewer, {
          maskAvatar: false,
        });

        await openScratchDisplay(page, context, scratch.token);
        await page.getByTestId('display-view-diorama').click();
        await expect(page.getByTestId('diorama-svg')).toBeVisible();
        await screenshotPage(page, tv);
      }
    },
  );
});
