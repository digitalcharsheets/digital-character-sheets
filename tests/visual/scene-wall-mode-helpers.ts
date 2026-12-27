import { expect, type BrowserContext, type Page } from '@playwright/test';

import type { ScenePatch } from '@/lib/scene';

import {
  openSceneEditorFromGallery,
  openScratchScenesTab,
} from './editor-helpers';
import { prepare, screenshotPage } from './helpers';
import { seedScratchScene } from './scene-scratch-helpers';

const LINE_ID = 'sp_WMB0000001';
const AREA_ID = 'sp_WMC0000001';
const FLOOR_ID = 'sp_WMA0000001';

const PATCH: ScenePatch = {
  texture: 'off',
  primitives: [
    {
      id: FLOOR_ID,
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 1,
      y: 1,
      w: 22,
      h: 14,
    },
    {
      id: LINE_ID,
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      wallMode: 'line',
      x: 3,
      y: 3,
      w: 6,
      h: 0.5,
    },
    {
      id: AREA_ID,
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      wallMode: 'area',
      x: 12,
      y: 5,
      w: 6,
      h: 3,
    },
  ],
  tokens: [],
};

async function openPanel(page: Page): Promise<void> {
  const panel = page.getByTestId('scene-properties-panel');
  if (await panel.isVisible()) return;
  await page.getByTestId('scene-editor-properties-toggle').click();
  await expect(panel).toBeVisible();
}

async function closePanel(page: Page): Promise<void> {
  const toggle = page.getByTestId('scene-editor-properties-toggle');
  if ((await toggle.count()) > 0) {
    const expanded = await toggle.getAttribute('aria-expanded');
    if (expanded === 'true') await toggle.click();
  }
}

async function selectWall(page: Page, id: string): Promise<void> {
  const box = await page.locator(`[data-primitive-id="${id}"]`).boundingBox();
  if (!box) throw new Error(`primitive ${id} is not visible`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await openPanel(page);
}

/** Общий сценарий визуальных кадров инспектора: line и area в одном окне. */
export async function checkWallModeInspector(
  page: Page,
  context: BrowserContext,
  screenshots: { line: string; area: string },
  theme: 'light' | 'dark' | 'warm' = 'light',
): Promise<void> {
  const scratch = await seedScratchScene(page, context, {
    scratchName: 'Wall mode inspector scratch',
    sceneName: 'Wall mode inspector',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    patch: PATCH,
  });
  await prepare(context, { authenticated: false, language: 'en', theme });
  await openScratchScenesTab(page, scratch.partyId);
  await page.getByTestId('scene-gallery-edit').first().click();
  await expect(page.getByTestId('scene-editor-overlay')).toBeVisible();
  await expect(page.getByTestId('scene-canvas')).toBeVisible();

  await selectWall(page, LINE_ID);
  await expect(page.getByTestId('scene-wall-mode-line')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#primitive-stroke')).toHaveCount(1);
  await screenshotPage(page, screenshots.line, {
    maskAvatar: false,
  });

  await closePanel(page);
  await selectWall(page, AREA_ID);
  await expect(page.getByTestId('scene-wall-mode-area')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#primitive-stroke')).toHaveCount(0);
  await screenshotPage(page, screenshots.area, {
    maskAvatar: false,
  });
}
