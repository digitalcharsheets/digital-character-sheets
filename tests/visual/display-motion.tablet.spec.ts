import { test } from '@playwright/test';

import { runFlatDisplayMotionScenario } from './display-motion-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';

test.use({ reducedMotion: 'no-preference' });

test(
  'планшет 810×1080: токен и подпись плавно доводятся',
  { tag: ['@tablet'] },
  async ({ page, context }) => {
    await page.setViewportSize({ width: 810, height: 1080 });
    await runFlatDisplayMotionScenario(page, context);
    await expectNoHorizontalOverflow(page);
    await expectNoRawI18nKeys(page, 'движение токенов на планшете (en)');
  },
);
