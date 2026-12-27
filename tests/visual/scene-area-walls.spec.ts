import { expect, test } from '@playwright/test';

import { getSceneTemplate } from '@/lib/scene';

import { screenshotPage } from './helpers';
import {
  openScratchDisplay,
  openScratchEditor,
  openScratchViewer,
  seedScratchScene,
} from './scene-scratch-helpers';

/**
 * Area-стены на реальных пресетах `room`/`corridor`/`arena`: редактор,
 * flat/skew, диорама, GM-RUN и ТВ. Старые line-эталоны (arena, viewer) не
 * меняются.
 */
test.describe('area-стены: room, corridor и arena', () => {
  test(
    'desktop: редактор, flat/skew, диорама, GM-RUN и ТВ для room, corridor и arena',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      for (const {
        templateId,
        sceneName,
        editor,
        flat,
        skew,
        diorama,
        gmRun,
        tv,
      } of [
        {
          templateId: 'room',
          sceneName: 'Area room',
          editor: 'area-room-editor-desktop-en.png',
          flat: 'area-room-flat-desktop-en.png',
          skew: 'area-room-skew-desktop-en.png',
          diorama: 'area-room-diorama-desktop-en.png',
          gmRun: 'area-room-gm-run-desktop-en.png',
          tv: 'area-room-tv-en.png',
        },
        {
          templateId: 'corridor',
          sceneName: 'Area corridor',
          editor: 'area-corridor-editor-desktop-en.png',
          flat: 'area-corridor-flat-desktop-en.png',
          skew: 'area-corridor-skew-desktop-en.png',
          diorama: 'area-corridor-diorama-desktop-en.png',
          gmRun: 'area-corridor-gm-run-desktop-en.png',
          tv: 'area-corridor-tv-en.png',
        },
        {
          templateId: 'arena',
          sceneName: 'Area arena',
          editor: 'area-arena-editor-desktop-en.png',
          flat: 'area-arena-flat-desktop-en.png',
          skew: 'area-arena-skew-desktop-en.png',
          diorama: 'area-arena-diorama-desktop-en.png',
          gmRun: 'area-arena-gm-run-desktop-en.png',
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

        await openScratchEditor(page, context, scratch.partyId, sceneName);
        await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
        await screenshotPage(page, editor, { maskAvatar: false });

        await openScratchViewer(page, context, scratch.partyId, sceneName);
        await page.getByTestId('scene-view-flat').click();
        await expect(
          page.getByTestId('scene-viewer').getByTestId('display-scene'),
        ).toHaveAttribute('data-view', 'flat');
        await expect(page.getByTestId('scene-canvas')).toBeVisible();
        await screenshotPage(page, flat, { maskAvatar: false });
        await page.getByTestId('scene-view-skew').click();
        await expect(
          page.getByTestId('scene-viewer').getByTestId('display-scene'),
        ).toHaveAttribute('data-view', 'skew');
        await screenshotPage(page, skew, { maskAvatar: false });
        await page.getByTestId('scene-view-diorama').click();
        await expect(page.getByTestId('diorama-svg')).toBeVisible();
        await screenshotPage(page, diorama, {
          maskAvatar: false,
        });

        await page.getByTestId('scene-viewer-run').click();
        await expect(page.getByTestId('gm-run')).toBeVisible();
        await expect(page.getByTestId('gm-run-map')).toBeVisible();
        await screenshotPage(page, gmRun, { maskAvatar: false });

        await openScratchDisplay(page, context, scratch.token);
        await page.getByTestId('display-view-diorama').click();
        await expect(page.getByTestId('diorama-svg')).toBeVisible();
        await screenshotPage(page, tv);
      }
    },
  );
});
