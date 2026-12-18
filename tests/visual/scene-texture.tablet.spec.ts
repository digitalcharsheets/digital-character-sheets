import { expect, test } from '@playwright/test';

import { blockingViolations } from './axe';
import {
  expectNoHorizontalOverflow,
  expectNoRawI18nKeys,
  screenshotPage,
} from './helpers';
import {
  captureTextureEditorState,
  closeTextureEditor,
  closeTextureSettings,
  expectDisplayTextureScene,
  expectEditorTextureCanvas,
  expectTextureEditorStateStable,
  expectTexturePanelFits,
  expectTextureTokenLabelsReadable,
  openTextureDisplay,
  openTextureEditor,
  openTextureSettings,
  patternMarkup,
  readTextureScene,
  seedTextureScenes,
  setTextureViaSelect,
} from './texture-helpers';

/**
 * ─── LANDMARK: SURFACE TEXTURE TABLET SCENARIO ────────────────────────────
 * Планшет 1024×768: свойства — выезжающая панель 340 px поверх канваса.
 * Select «Фактуры» доступен в сцене локации (фон/единицы заблокированы),
 * выбор Strong сохраняется, канвас перерисовывается без сдвига токенов,
 * подписей и портала; без панели виден весь мир, а на ТВ-экране 1024 px
 * (плоская карта, группы видов нет) та же сцена показывает Strong.
 */
test.describe('фактуры поверхностей сцены (планшет)', () => {
  test('tablet: панель 340 px, Select Soft → Strong, канвас и ТВ flat', async ({
    page,
    context,
  }) => {
    const scratch = await seedTextureScenes(page, context);
    await openTextureEditor(page, scratch.partyId);
    await openTextureSettings(page);
    await expectTexturePanelFits(page);

    const select = page.getByTestId('scene-texture-select');
    await expect(select).toContainText('Soft');
    const softRoot = await expectEditorTextureCanvas(page, 'soft');
    await expectTextureTokenLabelsReadable(page, softRoot);
    const stateBefore = await captureTextureEditorState(page);
    const softFloor = await patternMarkup(page, 'floor');
    await expectNoRawI18nKeys(page, 'редактор фактур Soft (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, редактор Soft: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-texture-editor-soft-tablet-en.png', {
      maskAvatar: false,
    });

    // В списке три пункта; выбор Strong сохраняется и перерисовывает канвас.
    await setTextureViaSelect(page, 'strong', { checkOptions: true });
    await expect(select).toContainText('Strong');
    const strongFloor = await patternMarkup(page, 'floor');
    expect(strongFloor, 'канвас перерисован Strong-рисунком').not.toBe(
      softFloor,
    );
    const strongRoot = await expectEditorTextureCanvas(page, 'strong');
    await expectTextureTokenLabelsReadable(page, strongRoot);
    const stateAfter = await captureTextureEditorState(page);
    expectTextureEditorStateStable(stateBefore, stateAfter);
    await expectTexturePanelFits(page);
    await expectNoRawI18nKeys(page, 'редактор фактур Strong (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, редактор Strong: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-texture-editor-strong-tablet-en.png', {
      maskAvatar: false,
    });

    // Без панели виден весь мир: Strong-паттерны на всех ролях и стенах.
    await closeTextureSettings(page);
    await expect(page.getByTestId('scene-properties-panel')).toBeHidden();
    const canvasRoot = await expectEditorTextureCanvas(page, 'strong');
    await expectTextureTokenLabelsReadable(page, canvasRoot);
    await expectNoRawI18nKeys(page, 'канвас Strong без панели (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, канвас Strong: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-texture-editor-canvas-tablet-en.png', {
      maskAvatar: false,
    });

    const saved = await readTextureScene(
      page,
      scratch.partyId,
      scratch.showcaseId,
    );
    expect(saved.texture, 'Strong сохранён с планшета').toBe('strong');

    // ТВ-экран на 1024 px: диорамы и группы видов нет, карта плоская.
    await closeTextureEditor(page);
    await openTextureDisplay(
      page,
      context,
      scratch.partyId,
      scratch.showcaseId,
    );
    await expect(page.getByTestId('display-view-group')).toHaveCount(0);
    const map = await expectDisplayTextureScene(page, 'flat', 'strong');
    await expect(map).toHaveAttribute('data-texture', 'strong');
    await expectTextureTokenLabelsReadable(page, map);
    await expectNoRawI18nKeys(page, 'ТВ flat Strong (планшет)');
    await expectNoHorizontalOverflow(page);
    expect(
      await blockingViolations(page),
      'планшет, ТВ flat Strong: axe serious/critical',
    ).toEqual([]);
    await screenshotPage(page, 'scene-texture-tv-flat-tablet-en.png');
  });
});
