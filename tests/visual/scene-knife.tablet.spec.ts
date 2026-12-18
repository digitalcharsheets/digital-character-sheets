import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoToasts,
  reloadApp,
  saveSceneEditor,
  trackRuntimeErrors,
} from './editor-helpers';
import { expectNoHorizontalOverflow, expectNoRawI18nKeys } from './helpers';
import {
  clearKnifeSelection,
  expectKnifeDomCounts,
  expectKnifeWindowSaved,
  KNIFE_AFTER_WINDOW_COUNT,
  KNIFE_DOM_AFTER_SPLIT,
  KNIFE_DOM_AFTER_WINDOW,
  KNIFE_DOM_SEED,
  knifeSplitBothRounds,
  knifeWindowArch,
  knifeWindowWall,
  openKnifeEditor,
  openKnifeEditorFromGallery,
  readKnifeScene,
  seedKnifeParty,
  selectKnifeSplit,
  selectKnifeWindow,
} from './scene-knife-helpers';

/**
 * ─── LANDMARK: SCENE KNIFE TABLET SCENARIO ────────────────────────────────
 * Планшет 1024×768 (проект `tablet`): редактор полный (read-only только
 * `<768`), тулбар и вторая строка ножа доступны. Проверяем доступность
 * инструмента, режимов Split/Window и ширины проёма, жесты ножа в планшетном
 * кадре (Split обоих кругов, Window круглой и прямой стен) и сохранение/F5.
 * Эталоны не снимаются: вёрстка тулбара и панели не менялись (PNG сценария B
 * — desktop); здесь проверяется полоса 768…1299 px без overflow и axe.
 */
test.describe('нож: круг, стена и окно (планшет)', () => {
  test('tablet: режимы ножа доступны, Split/Window работают, F5 сохраняет', async ({
    page,
    context,
  }) => {
    const errors = trackRuntimeErrors(page);
    const scratch = await seedKnifeParty(page, context);
    await openKnifeEditor(page, scratch);
    await expectKnifeDomCounts(page, KNIFE_DOM_SEED);
    await expectNoToasts(page);

    // Инструмент и вторая строка ножа доступны в планшетной раскладке:
    // Split по умолчанию, подсказка и курсор-крестик видны.
    await selectKnifeSplit(page);
    await expect(page.getByTestId('scene-tool-knife')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoRawI18nKeys(page, 'нож Split (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'нож Split (планшет): axe serious/critical',
    ).toEqual([]);

    await knifeSplitBothRounds(page);
    await expect(page.getByTestId('primitive-selection')).toHaveCount(4);
    await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_SPLIT);
    await clearKnifeSelection(page);

    // Режим «Окно»: переключатель, подпись ширины проёма и выбор 2 доступны.
    await selectKnifeWindow(page, 2);
    await expect(page.getByTestId('scene-knife-window-1')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.getByTestId('scene-knife-window-2')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await knifeWindowArch(page);
    await expect(page.getByTestId('primitive-selection')).toHaveCount(1);
    await clearKnifeSelection(page);
    await knifeWindowWall(page);
    await expect(page.getByTestId('primitive-selection')).toHaveCount(2);
    await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_WINDOW);
    await clearKnifeSelection(page);
    await expectNoToasts(page);

    await saveSceneEditor(page);
    expectKnifeWindowSaved(await readKnifeScene(page, scratch));
    await expectNoRawI18nKeys(page, 'нож Window (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'нож Window (планшет): axe serious/critical',
    ).toEqual([]);

    // F5: редактор закрылся, сцена сохранила дуги и части прямой.
    await reloadApp(page);
    await expect(page.getByTestId('scenes-library')).toBeVisible();
    await openKnifeEditorFromGallery(page, KNIFE_AFTER_WINDOW_COUNT);
    await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_WINDOW);
    expectKnifeWindowSaved(await readKnifeScene(page, scratch));
    await expectNoToasts(page);
    await expectNoHorizontalOverflow(page);

    expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
    expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
    expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
  });
});
