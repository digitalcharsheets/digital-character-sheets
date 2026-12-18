import { expect, test } from '@playwright/test';

import {
  expectNoToasts,
  reloadApp,
  trackRuntimeErrors,
} from './editor-helpers';
import { expectNoHorizontalOverflow, screenshotPage } from './helpers';
import {
  applyResizeInEditor,
  expectResizeAfterSave,
  expectResizeOverview,
  openResizeOverview,
  RESIZE_LAYOUT_AFTER,
  RESIZE_LAYOUT_BEFORE,
  seedResizeParty,
} from './scene-resize-helpers';

/**
 * ─── LANDMARK: SCENE RESIZE VISUAL SCENARIO ───────────────────────────────
 * SCENE_WORKFLOW §5.2, сценарий A (D3): сцена у правого края холста растёт
 * 4×4 → 24×8, серверный авто-фит расширяет холст локации 130×130 → 150×130 и
 * сдвигает соседа без нахлёста. Сквозной путь: сид → обзор → «Edit» сцены A →
 * `#scene-cols`/`#scene-rows` → «Готово» → PATCH → обзор и список без F5 →
 * F5 сохраняет; PNG обзора после ресайза (desktop).
 *
 * Авто-фит проверяется по факту: A остаётся в (126, 0), сосед B 4×4 уезжает
 * из (126, 4) в (122, 4) (равноудалённые кандидаты (122, 4) и (126, 8),
 * тай-брейк — меньший x). Плитки карты читаются в клетках и в пикселях:
 * касание стороной — не нахлёст, выход за холст запрещён.
 *
 * Шаги сценария и проверки живут в `scene-resize-helpers.ts`: тот же путь
 * повторяет планшетный спек через slide-over, и spec остаётся сценарием.
 */
test.describe('ресайз сцены в локации', () => {
  test(
    'desktop: A 4×4 → 24×8, холст 150×130, сосед сдвинут, F5 сохраняет',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const errors = trackRuntimeErrors(page);
      const scratch = await seedResizeParty(page, context);

      // ── Исходная раскладка: 130×130, A в (126,0), B в (126,4) вплотную ──
      await openResizeOverview(page, scratch, RESIZE_LAYOUT_BEFORE);
      expect(new URL(page.url()).searchParams.get('location')).toBe(
        scratch.locationId,
      );
      await expectNoToasts(page);
      await expectNoHorizontalOverflow(page);

      // ── Редактор A: 4×4 → 24×8 → «Готово» → PATCH с авто-фитом ─────────
      await applyResizeInEditor(page, scratch);

      // ── Без F5: обзор и список уже с холстом 150×130 и сдвинутым B ─────
      await expectResizeAfterSave(page, scratch, 'обзор после ресайза (en)');
      await screenshotPage(page, 'locations-overview-resize-desktop-en.png');

      // ── F5: адрес обзора, холст и сдвиг B сохраняются ──────────────────
      await reloadApp(page);
      await expect(page.getByTestId('location-overview')).toBeVisible();
      await expectResizeOverview(page, scratch, RESIZE_LAYOUT_AFTER);
      expect(
        new URL(page.url()).searchParams.get('location'),
        'F5 вернул обзор той же локации',
      ).toBe(scratch.locationId);
      await expectNoToasts(page);
      await expectNoHorizontalOverflow(page);

      expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
      expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
      expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
    },
  );
});
