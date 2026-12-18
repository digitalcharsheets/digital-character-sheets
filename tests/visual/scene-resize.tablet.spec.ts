import { expect, test } from '@playwright/test';

import { trackRuntimeErrors } from './editor-helpers';
import {
  applyResizeInEditor,
  expectResizeAfterSave,
  openResizeOverview,
  RESIZE_LAYOUT_BEFORE,
  seedResizeParty,
} from './scene-resize-helpers';

/**
 * ─── LANDMARK: SCENE RESIZE TABLET SCENARIO ───────────────────────────────
 * Планшет 1024×768 (проект `tablet`): редактор доступен (read-only только
 * `<768`), но свойства — выезжающая панель 340 px. Сценарий A повторяется
 * через slide-over: «Свойства» → вкладка «Сцена» → `#scene-cols`/`#scene-rows`
 * → «Готово»; обзор получает холст 150×130 и сдвинутого соседа без F5.
 * Эталоны не снимаются: вёрстка и тулбар не менялись (PNG сценария A —
 * desktop), здесь проверяются доступность и раскладка планшетной полосы.
 *
 * Общий путь с desktop-спеком — в `scene-resize-helpers.ts`, отличие только в
 * `slideOver: true` (панель свойств скрыта до открытия).
 */
test.describe('ресайз сцены в локации (планшет)', () => {
  test('tablet: ресайз A через slide-over, холст 150×130, сосед сдвинут', async ({
    page,
    context,
  }) => {
    const errors = trackRuntimeErrors(page);
    const scratch = await seedResizeParty(page, context);
    await openResizeOverview(page, scratch, RESIZE_LAYOUT_BEFORE);
    await applyResizeInEditor(page, scratch, { slideOver: true });
    await expectResizeAfterSave(page, scratch, 'обзор после ресайза (планшет)');

    expect(errors.pageErrors, 'ошибки страницы за сценарий').toEqual([]);
    expect(errors.consoleErrors, 'console.error за сценарий').toEqual([]);
    expect(errors.apiErrors, 'ответы API ≥ 400 за сценарий').toEqual([]);
  });
});
