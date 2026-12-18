import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoToasts,
  expectToast,
  reloadApp,
  saveSceneEditor,
  trackRuntimeErrors,
} from './editor-helpers';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  clearKnifeSelection,
  expectKnifeDomCounts,
  expectKnifeSplitSaved,
  expectKnifeWindowSaved,
  KNIFE_AFTER_WINDOW_COUNT,
  KNIFE_DOM_AFTER_SPLIT,
  KNIFE_DOM_AFTER_WINDOW,
  KNIFE_DOM_SEED,
  knifeMissDecorSeam,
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
 * ─── LANDMARK: SCENE KNIFE VISUAL SCENARIO ────────────────────────────────
 * SCENE_WORKFLOW §5.2, сценарий B (D3): круглая стена и заполненный круг под
 * Split, «Окно» 2 клетки через круглую и прямую стены, сохранение и F5.
 *
 * Сцена «Knife lab» 24×24 приходит из PATCH-фикстуры (`tests/support/
 * scene-knife.ts`): верхний ряд — круглая стена (7,7) r=3 и заливка (17,7)
 * r=3, нижний — круглая стена (7,18) r=3 и прямая [(14,18)…(22,18)], между
 * ними открытая не-стена. Геометрия проверяется строго по сохранённой сцене:
 *   • Split горизонталью y=7 → 4 `arc`: стена — 2 открытые без крышек,
 *     заливка — 2 закрытые (дуга + хорда), подписи/роли/толщина/группа целы,
 *     `polygon`/`path` не появляются;
 *   • Window 2 в круглую стену → одна открытая C-образная `arc` с проёмом
 *     ровно 2 клетки по дуге;
 *   • Window 2 поперёк прямой → две открытые `polyline` с подписью у первой;
 *   • промах по открытой не-стене → тост `scenes.knifeNothing`, сцена не
 *     меняется;
 *   • Save → F5 → повторное открытие: типы и геометрия на месте.
 * PNG: результат Split и результат Window (desktop, en).
 *
 * Точная геометрия ножа покрыта unit-тестами `scene-knife-*`; здесь сквозной
 * UI-путь, строгий разбор сервера и эталоны.
 */

test.describe('нож: круг, стена и окно', () => {
  test(
    'desktop: Split круга и стены, Window круглой и прямой, сохранение и F5',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const errors = trackRuntimeErrors(page);
      const scratch = await seedKnifeParty(page, context);
      await openKnifeEditor(page, scratch);
      await expectKnifeDomCounts(page, KNIFE_DOM_SEED);
      await expectNoToasts(page);
      await expectNoHorizontalOverflow(page);

      // ── Split: горизонталь y=7 через круглую стену и заливку ───────────
      await selectKnifeSplit(page);
      await knifeSplitBothRounds(page);
      // Новые части становятся выделением ножа; снимаем его перед следующим
      // жестом, иначе нож резал бы только выбранные дуги.
      await expect(page.getByTestId('primitive-selection')).toHaveCount(4);
      await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_SPLIT);
      await clearKnifeSelection(page);
      await expectNoToasts(page);

      await saveSceneEditor(page);
      const splitScene = await readKnifeScene(page, scratch);
      expectKnifeSplitSaved(splitScene);
      await expectNoRawI18nKeys(page, 'редактор после Split (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор после Split: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-knife-split-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // ── Window 2: круглая стена → C-образная дуга ──────────────────────
      await selectKnifeWindow(page, 2);
      await knifeWindowArch(page);
      await expect(page.getByTestId('primitive-selection')).toHaveCount(1);
      await expect(page.locator('[data-primitive-kind="ellipse"]')).toHaveCount(
        0,
      );
      await expect(page.locator('[data-primitive-kind="arc"]')).toHaveCount(5);
      await clearKnifeSelection(page);

      // ── Window 2: прямая стена → две открытые части ────────────────────
      await knifeWindowWall(page);
      await expect(page.getByTestId('primitive-selection')).toHaveCount(2);
      await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_WINDOW);
      await clearKnifeSelection(page);
      await expectNoToasts(page);

      await saveSceneEditor(page);
      const windowScene = await readKnifeScene(page, scratch);
      expectKnifeWindowSaved(windowScene);
      await expectNoRawI18nKeys(page, 'редактор после Window (en)');
      await expectNoHorizontalOverflow(page);
      expect(
        await blockingViolations(page),
        'редактор после Window: axe serious/critical',
      ).toEqual([]);
      await screenshotPage(page, 'scene-knife-window-desktop-en.png', {
        maskAvatar: false,
        maxDiffPixelRatio: 0.02,
      });

      // ── Не-стена в Window игнорируется: тост, сцена не меняется ────────
      await knifeMissDecorSeam(page);
      await expectToast(
        page,
        'The knife did not cross any eligible wall or shape',
      );
      await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_WINDOW);
      await expect(page.getByTestId('primitive-selection')).toHaveCount(0);
      await expect(page.getByTestId('scene-save-state')).toHaveText('Saved');
      const afterMiss = await readKnifeScene(page, scratch);
      expect(afterMiss.rev, 'промах ножом не сохраняет сцену').toBe(
        windowScene.rev,
      );
      expectKnifeWindowSaved(afterMiss);

      // ── F5 и повторное открытие: типы и геометрия пережили перезагрузку ─
      await reloadApp(page);
      await expect(page.getByTestId('scenes-library')).toBeVisible();
      await openKnifeEditorFromGallery(page, KNIFE_AFTER_WINDOW_COUNT);
      await expectKnifeDomCounts(page, KNIFE_DOM_AFTER_WINDOW);
      const persisted = await readKnifeScene(page, scratch);
      expect(persisted.rev, 'F5 не меняет ревизию сцены').toBe(windowScene.rev);
      expectKnifeWindowSaved(persisted);
      await expectNoToasts(page);
      await expectNoHorizontalOverflow(page);

      expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
      expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
      expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
    },
  );
});
