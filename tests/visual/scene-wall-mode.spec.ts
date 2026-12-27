import { test } from '@playwright/test';

import { checkWallModeInspector } from './scene-wall-mode-helpers';

test(
  'инспектор: режим line и area',
  { tag: ['@desktop'] },
  async ({ page, context }) => {
    await checkWallModeInspector(page, context, {
      line: 'scene-wall-mode-line-en.png',
      area: 'scene-wall-mode-area-en.png',
    });
  },
);
