import { test } from '@playwright/test';

import { checkWallModeInspector } from './scene-wall-mode-helpers';

for (const { theme, line, area } of [
  {
    theme: 'light' as const,
    line: 'scene-wall-mode-line-en.png',
    area: 'scene-wall-mode-area-en.png',
  },
  {
    theme: 'dark' as const,
    line: 'scene-wall-mode-line-dark-en.png',
    area: 'scene-wall-mode-area-dark-en.png',
  },
  {
    theme: 'warm' as const,
    line: 'scene-wall-mode-line-warm-en.png',
    area: 'scene-wall-mode-area-warm-en.png',
  },
]) {
  test(
    `инспектор: режим line и area (${theme})`,
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await checkWallModeInspector(page, context, { line, area }, theme);
    },
  );
}
